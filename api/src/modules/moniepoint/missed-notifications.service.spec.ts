import { encryptSecret } from '../../common';
import { MissedNotificationsService } from './missed-notifications.service';

const key = 'a'.repeat(64);

describe('MissedNotificationsService.check', () => {
  const line = (reference: string) => ({
    at: new Date('2026-12-19T15:00:00Z'),
    amount: 500,
    terminalId: 'T1',
    reference: `${reference}_BUSINESS_CREDIT_0`,
  });
  const prisma = {
    organization: {
      findUnique: jest.fn().mockResolvedValue({
        timezone: 'Africa/Lagos',
        shiftStartTime: '06:00',
        shiftEndTime: '06:00',
        moniepointBusinessId: '42',
        moniepointClientSecretEncrypted: encryptSecret('mptp_test', key),
      }),
    },
    moniepointStatementLine: { findMany: jest.fn().mockResolvedValue([line('got'), line('failed'), line('never')]) },
    payment: { findMany: jest.fn().mockResolvedValue([{ moniepointReference: 'got' }]) },
    moniepointUnreconciledTransfer: { findMany: jest.fn().mockResolvedValue([]) },
    moniepointReferenceClaim: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const config = { get: (name: string) => (name === 'moniepoint.encryptionKey' ? key : undefined) };
  const service = new MissedNotificationsService(prisma as never, config as never);
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

  afterEach(() => jest.restoreAllMocks());

  it('says which statement payments never arrived and what the log shows, using only GETs', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url) =>
      String(url).includes('subscription-events')
        ? reply({ content: [{ status: 'FAILED', transactionReference: 'failed' }], last: true })
        : reply({ content: [{ id: 'sub-1', status: 'ACTIVE', endpointUrl: 'https://example.test/hook' }] }),
    );

    const result = await service.check('org', '2026-12-19', '2026-12-19');

    expect(result.missing.map((m) => [m.reference, m.delivery])).toEqual([
      ['failed', 'FAILED'],
      ['never', 'NO_EVENT'],
    ]);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer mptp_test', 'MP-POS-BUSINESS-ID': '42' });
      expect(String(url)).toContain('https://api.pos.moniepoint.com/v1/webhook-subscription');
    }
  });

  it('passes on why Moniepoint refused', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 401, json: async () => ({ message: 'Invalid key provided.' }) } as Response);
    await expect(service.check('org', '2026-12-19', '2026-12-19')).rejects.toThrow('Invalid key provided.');
  });

  it('refuses a long range', async () => {
    await expect(service.check('org', '2026-12-01', '2026-12-19')).rejects.toThrow('up to 8 days');
  });
});
