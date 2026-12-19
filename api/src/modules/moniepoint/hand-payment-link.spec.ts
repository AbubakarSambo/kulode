import { linkHandPaymentToWaitingTransfer, moniepointMethodToCorrectTo } from './hand-payment-link';

const noType = { paymentType: { findFirst: jest.fn().mockResolvedValue(null) } };

describe('moniepointMethodToCorrectTo', () => {
  it.each([
    ['Cash', 'TRANSFER', 'MONIEPOINT_TRANSFER'],
    ['Cash', 'CARD', 'MONIEPOINT_POS'],
    ['Card (MP)', 'TRANSFER', 'MONIEPOINT_TRANSFER'],
    ['Bank Transfer', 'CARD', 'MONIEPOINT_POS'],
  ] as const)('%s with a Moniepoint %s becomes %s', async (hand, source, expected) => {
    expect(await moniepointMethodToCorrectTo(noType as never, 'org-1', hand, source)).toBe(expected);
  });

  it.each([
    ['Moniepoint transfer', 'TRANSFER'],
    ['Card (MP)', 'CARD'],
    ['Bank Transfer', 'TRANSFER'],
    ['GTBank', 'TRANSFER'],
  ] as const)('%s with a Moniepoint %s is left as recorded', async (hand, source) => {
    expect(await moniepointMethodToCorrectTo(noType as never, 'org-1', hand, source)).toBeNull();
  });
});

describe('linkHandPaymentToWaitingTransfer', () => {
  const payment = { id: 'p1', organizationId: 'org-1', orderId: 'o1', amount: 5000, paymentMethod: 'Cash', createdAt: new Date() };
  const tx = (source: 'TRANSFER' | 'CARD') => ({
    ...noType,
    moniepointUnreconciledTransfer: {
      findMany: jest.fn().mockResolvedValue([{ id: 't1', transactionReference: 'ref-1', source }]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    payment: { update: jest.fn() },
  });

  it('changes a Cash payment to the method Moniepoint reports and says so', async () => {
    const db = tx('TRANSFER');
    const result = await linkHandPaymentToWaitingTransfer(db as never, payment);
    expect(result?.paymentMethod).toBe('MONIEPOINT_TRANSFER');
    expect(db.payment.update.mock.calls[0][0].data).toEqual({
      moniepointReference: 'ref-1',
      paymentMethod: 'MONIEPOINT_TRANSFER',
      originalPaymentMethod: 'Cash',
    });
    expect(db.moniepointUnreconciledTransfer.updateMany.mock.calls[0][0].data.resolutionNotes).toContain('changed from Cash');
  });

  it('keeps the cashier\'s method when it already agrees', async () => {
    const db = tx('TRANSFER');
    const result = await linkHandPaymentToWaitingTransfer(db as never, { ...payment, paymentMethod: 'Moniepoint transfer' });
    expect(result?.paymentMethod).toBe('Moniepoint transfer');
    expect(db.payment.update.mock.calls[0][0].data).toEqual({ moniepointReference: 'ref-1' });
  });
});
