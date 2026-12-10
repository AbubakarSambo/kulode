import { computeOrderCharges, discountForTargetTotal } from './order-charges';

const rates = { taxRate: 7.5, entertainmentTaxRate: 0, serviceChargeRate: 2.5 };

const totalAfter = (subtotal: number, discount: number, fee = 0, serviceCharge = true) => {
  const after = subtotal - discount;
  const c = computeOrderCharges(after, rates, true, false, serviceCharge);
  return Math.round((after + c.taxAmount + c.serviceChargeAmount + fee) * 100) / 100;
};

describe('discountForTargetTotal', () => {
  it('finds the pre-tax discount that lands a bill on a flat total', () => {
    const discount = discountForTargetTotal(1627900, 1500000, 0, rates, true, false, true);
    expect(discount).toBeCloseTo(264263.64, 2);
    expect(totalAfter(1627900, discount)).toBe(1500000);
  });

  it('lands exactly on round targets across awkward subtotals', () => {
    for (const subtotal of [1000, 4750, 18325, 99999.99, 1627900]) {
      const target = Math.round(subtotal * 0.8 / 100) * 100;
      const discount = discountForTargetTotal(subtotal, target, 0, rates, true, false, true);
      expect(Math.abs(totalAfter(subtotal, discount) - target)).toBeLessThanOrEqual(0.01);
    }
  });

  it('keeps delivery out of the discountable amount', () => {
    const discount = discountForTargetTotal(10000, 9000, 3500, rates, true, false, false);
    expect(totalAfter(10000, discount, 3500, false)).toBe(9000);
  });

  it('only counts the charges that apply to the order', () => {
    const discount = discountForTargetTotal(10000, 9000, 0, rates, false, false, false);
    expect(discount).toBe(1000);
  });
});
