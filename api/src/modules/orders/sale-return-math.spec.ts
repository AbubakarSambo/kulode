import { computeReturnRefund } from './sale-return-math';

// A ₦10,000 basket (2 x 3,000 + 1 x 4,000), 7.5% VAT, no discount: ₦10,750 paid.
const order = { subtotalK: 1_000_000, totalK: 1_075_000, deliveryFeeK: 0, vatAmountK: 75_000, refundedK: 0 };

describe('computeReturnRefund', () => {
  it('gives back the price plus its share of VAT', () => {
    const r = computeReturnRefund(order, [{ lineAmountK: 600_000, quantitySold: 2, quantityReturned: 1 }], false);
    expect(r.totalK).toBe(322_500); // 3,000 + 7.5%
    expect(r.vatK).toBe(22_500);
  });

  it('takes a discount share off', () => {
    // ₦1,000 discount before VAT: total = (10,000 - 1,000) x 1.075 = 9,675
    const discounted = { ...order, totalK: 967_500, vatAmountK: 67_500 };
    const r = computeReturnRefund(discounted, [{ lineAmountK: 400_000, quantitySold: 1, quantityReturned: 1 }], false);
    expect(r.totalK).toBe(387_000); // 4,000 x 0.9675
  });

  it('a full return adds up to exactly what was paid, however it is split', () => {
    const first = computeReturnRefund(order, [{ lineAmountK: 600_000, quantitySold: 2, quantityReturned: 1 }], false);
    const last = computeReturnRefund(
      { ...order, refundedK: first.totalK },
      [
        { lineAmountK: 600_000, quantitySold: 2, quantityReturned: 1 },
        { lineAmountK: 400_000, quantitySold: 1, quantityReturned: 1 },
      ],
      true,
    );
    expect(first.totalK + last.totalK).toBe(1_075_000);
    expect(last.perLineK.reduce((a, b) => a + b, 0)).toBe(last.totalK);
  });

  it('never refunds delivery', () => {
    const withDelivery = { ...order, totalK: 1_175_000, deliveryFeeK: 100_000 };
    const r = computeReturnRefund(withDelivery, [{ lineAmountK: 1_000_000, quantitySold: 1, quantityReturned: 1 }], true);
    expect(r.totalK).toBe(1_075_000);
  });
});
