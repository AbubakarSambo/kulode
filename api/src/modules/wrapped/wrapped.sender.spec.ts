import { WrappedSender } from './wrapped.sender';

const claimedRow = { id: 'row-1', organization_id: 'org-1', customer_id: 'c1', send_attempts: 1 };

function setup(opts: { enabled?: boolean; row?: Record<string, unknown> | null } = {}) {
  const row = opts.row === undefined
    ? {
        id: 'row-1', token: 't', data: { firstName: 'Ada', year: 2026 }, revokedAt: null,
        customer: { phone: '08031298465', messageConsentAt: new Date() },
        organization: { id: 'org-1', name: 'The Courtyard', phoneCountry: 'NG', isTestAccount: false, wrappedEnabled: true },
      }
    : opts.row;
  const prisma = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'row-1' }]).mockResolvedValueOnce([claimedRow]),
    customerWrapped: { findUnique: jest.fn().mockResolvedValue(row), update: jest.fn().mockResolvedValue({}) },
  };
  const send = { sendingEnabled: opts.enabled ?? true, sendLink: jest.fn().mockResolvedValue('wamid.9') };
  return { sender: new WrappedSender(prisma as never, send as never), prisma, send };
}

const lastUpdate = (prisma: ReturnType<typeof setup>['prisma']) => {
  const calls = prisma.customerWrapped.update.mock.calls;
  return calls[calls.length - 1][0].data;
};

describe('WrappedSender', () => {
  it('sends a queued message and marks it sent', async () => {
    const { sender, prisma, send } = setup();
    await sender.run();
    expect(send.sendLink).toHaveBeenCalledWith(expect.objectContaining({ id: 'org-1' }), expect.anything(), '+2348031298465');
    expect(lastUpdate(prisma)).toMatchObject({ sendStatus: 'SENT', providerMessageId: 'wamid.9' });
  });

  it('claims and sends nothing while sending is switched off', async () => {
    const { sender, prisma, send } = setup({ enabled: false });
    await sender.run();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(send.sendLink).not.toHaveBeenCalled();
  });

  it.each([
    ['a demo business', { organization: { id: 'org-1', name: 'X', phoneCountry: 'NG', isTestAccount: true, wrappedEnabled: true } }, 'never sent'],
    ['a feature switched off since queueing', { organization: { id: 'org-1', name: 'X', phoneCountry: 'NG', isTestAccount: false, wrappedEnabled: false } }, 'switched off'],
    ['a link turned off since queueing', { revokedAt: new Date() }, 'turned off'],
    ['a diner with no consent', { customer: { phone: '08031298465', messageConsentAt: null } }, 'consent'],
    ['a diner with no number', { customer: { phone: null, messageConsentAt: new Date() } }, 'phone'],
  ])('skips %s without sending', async (_name, override, reason) => {
    const base = {
      id: 'row-1', token: 't', data: {}, revokedAt: null,
      customer: { phone: '08031298465', messageConsentAt: new Date() },
      organization: { id: 'org-1', name: 'X', phoneCountry: 'NG', isTestAccount: false, wrappedEnabled: true },
    };
    const { sender, prisma, send } = setup({ row: { ...base, ...override } });
    await sender.run();
    expect(send.sendLink).not.toHaveBeenCalled();
    expect(lastUpdate(prisma).sendStatus).toBe('SKIPPED');
    expect(lastUpdate(prisma).sendError).toMatch(new RegExp(reason, 'i'));
  });

  it('retries a failure, then gives up after the last attempt', async () => {
    const first = setup();
    first.send.sendLink.mockRejectedValue(new Error('boom'));
    await first.sender.run();
    expect(lastUpdate(first.prisma)).toEqual({ sendError: 'boom' }); // stays PENDING: the claim already pushed the next try back

    const last = setup();
    last.prisma.$queryRaw.mockReset().mockResolvedValueOnce([{ id: 'row-1' }]).mockResolvedValueOnce([{ ...claimedRow, send_attempts: 3 }]);
    last.send.sendLink.mockRejectedValue(new Error('boom'));
    await last.sender.run();
    expect(lastUpdate(last.prisma)).toEqual({ sendStatus: 'FAILED', sendError: 'boom' });
  });
});
