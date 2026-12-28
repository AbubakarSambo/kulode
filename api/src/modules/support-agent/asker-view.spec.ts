import { limitForAsker } from './asker-view';

const account = {
  plan: { stored: 'PRO', effective: 'FREE', status: 'EXPIRED', billingPeriod: 'MONTHLY', trialEndsOn: null, subscriptionEndsOn: '2026-12-01', grandfathered: false, readOnly: true },
  restrictedPages: ['inventory'], maxUsers: 3, mode: 'RESTAURANT', onlineOrdering: null, enabledModules: 'POS',
  findings: [
    { code: 'SUBSCRIPTION_EXPIRED', severity: 'problem', evidence: { plan: 'PRO' }, fix: 'renew', kb: 'a' },
    { code: 'PAYMENT_PAST_DUE', severity: 'note', evidence: {}, fix: 'check the payment method', kb: 'a' },
  ],
};
const closing = {
  days: 7, moniepointConnected: true, closedPaid: { total: 412, byMoniepoint: 300, byPaystackLink: 0, byStaff: 112 }, waitingForPayment: 9,
  findings: [{ code: 'MONIEPOINT_CLOSED_ORDERS', severity: 'info', evidence: { orders: 300, ofAllClosed: 412 }, fix: 'by design', kb: 'm' }],
};

describe('limitForAsker', () => {
  it('gives admins and the practice chat everything', () => {
    for (const roles of [undefined, ['ADMIN'], ['SUPER_ADMIN'], ['WAITER', 'ADMIN']] as any[]) {
      expect(limitForAsker('get_account_context', account, roles)).toBe(account);
      expect(limitForAsker('diagnose_order_closing', closing, roles)).toBe(closing);
    }
  });

  it.each(['MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'STAFF'] as const)('tells a %s the account is read-only, but no billing details', (role) => {
    expect(limitForAsker('get_account_context', account, [role])).toEqual({
      plan: { effective: 'FREE', readOnly: true }, restrictedPages: ['inventory'], mode: 'RESTAURANT', onlineOrdering: null, enabledModules: 'POS',
      findings: [{ code: 'SUBSCRIPTION_EXPIRED', severity: 'problem', fix: 'renew', kb: 'a' }],
    });
  });

  it('gives order counts only to people who can open Payments', () => {
    expect(limitForAsker('diagnose_order_closing', closing, ['CASHIER'])).toBe(closing);
    for (const role of ['WAITER', 'KITCHEN', 'STOREKEEPER', 'STAFF'] as const) {
      const seen = JSON.stringify(limitForAsker('diagnose_order_closing', closing, [role]));
      expect(seen).toContain('MONIEPOINT_CLOSED_ORDERS');
      expect(seen).not.toMatch(/412|300|112/);
    }
  });

  it('leaves the printing and stock checks alone', () => {
    const r = { findings: [] };
    expect(limitForAsker('diagnose_item_printing', r, ['WAITER'])).toBe(r);
  });
});
