import { invoiceTotals, lineTotals, storedInvoiceDiscount } from './invoice-totals';

describe('lineTotals', () => {
  it('leaves a line with no discount at quantity × price', () => {
    expect(lineTotals({ quantity: 3, unitPrice: 2000 })).toEqual({ discountType: null, discountValue: 0, discountAmount: 0, amount: 6000 });
  });

  it('takes a % off the line total', () => {
    expect(lineTotals({ quantity: 3, unitPrice: 2000, discountType: 'PERCENTAGE', discountValue: 10 }))
      .toEqual({ discountType: 'PERCENTAGE', discountValue: 10, discountAmount: 600, amount: 5400 });
  });

  it('takes a fixed amount off the line total, not off each unit', () => {
    expect(lineTotals({ quantity: 3, unitPrice: 2000, discountType: 'FIXED', discountValue: 500 }).amount).toBe(5500);
  });

  it('never takes a line below zero', () => {
    expect(lineTotals({ quantity: 1, unitPrice: 1000, discountType: 'FIXED', discountValue: 5000 })).toMatchObject({ discountAmount: 1000, amount: 0 });
    expect(lineTotals({ quantity: 1, unitPrice: 1000, discountType: 'PERCENTAGE', discountValue: 150 })).toMatchObject({ discountAmount: 1000, amount: 0 });
  });

  it('treats a zero discount as none, whatever type was sent', () => {
    expect(lineTotals({ quantity: 1, unitPrice: 100, discountType: 'FIXED', discountValue: 0 }).discountType).toBeNull();
  });

  it('rounds to kobo', () => {
    expect(lineTotals({ quantity: 3, unitPrice: 333.33, discountType: 'PERCENTAGE', discountValue: 12.5 }))
      .toMatchObject({ discountAmount: 125, amount: 874.99 });
  });
});

describe('invoiceTotals', () => {
  const lines = [
    { quantity: 3, unitPrice: 2000, discountType: 'FIXED', discountValue: 500 }, // 5,500
    { quantity: 1, unitPrice: 4500 }, // 4,500
  ];

  it('sums discounted lines, then applies the invoice discount, then VAT', () => {
    const t = invoiceTotals(lines, { type: 'PERCENTAGE', value: 10 }, 7.5);
    expect(t.subtotal).toBe(10000);
    expect(t.discountAmount).toBe(1000);
    expect(t.taxAmount).toBe(675);
    expect(t.total).toBe(9675);
  });

  it('caps a fixed invoice discount at the subtotal, so the total is never negative', () => {
    const t = invoiceTotals(lines, { type: 'FIXED', value: 50000 }, 7.5);
    expect(t).toMatchObject({ discountType: 'FIXED', discountPercent: 0, discountAmount: 10000, taxAmount: 0, total: 0 });
  });

  it('caps a % invoice discount at 100', () => {
    expect(invoiceTotals(lines, { type: 'PERCENTAGE', value: 120 }, 0)).toMatchObject({ discountPercent: 100, total: 0 });
  });

  it('matches the old maths for an invoice with no line discounts', () => {
    const t = invoiceTotals([{ quantity: 2, unitPrice: 15000 }], { type: 'PERCENTAGE', value: 5 }, 7.5);
    expect(t).toMatchObject({ subtotal: 30000, discountAmount: 1500, taxAmount: 2137.5, total: 30637.5 });
  });
});

describe('storedInvoiceDiscount', () => {
  it('reads a fixed discount back from discountAmount', () => {
    expect(storedInvoiceDiscount({ discountType: 'FIXED', discountPercent: '0', discountAmount: '2500' })).toEqual({ type: 'FIXED', value: 2500 });
    expect(storedInvoiceDiscount({ discountType: 'PERCENTAGE', discountPercent: '10', discountAmount: '1000' })).toEqual({ type: 'PERCENTAGE', value: 10 });
  });
});
