import { Prisma } from '@prisma/client';

export interface ChargeRates {
  taxRate: Prisma.Decimal | number;
  entertainmentTaxRate: Prisma.Decimal | number;
  serviceChargeRate: Prisma.Decimal | number;
}

// "Charges" rather than "tax" since service charge is a fee, not a tax — kept out of taxAmount,
// callers add serviceChargeAmount into the order total separately.
export function computeOrderCharges(
  subtotal: number,
  rates: ChargeRates,
  applyVat: boolean,
  applyEntertainmentTax: boolean,
  applyServiceCharge: boolean,
) {
  const amount = (applies: boolean, rate: Prisma.Decimal | number) =>
    Math.round(subtotal * ((applies ? Number(rate) : 0) / 100) * 100) / 100;
  const vatAmount = amount(applyVat, rates.taxRate);
  const entertainmentTaxAmount = amount(applyEntertainmentTax, rates.entertainmentTaxRate);
  const serviceChargeAmount = amount(applyServiceCharge, rates.serviceChargeRate);
  return { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount: vatAmount + entertainmentTaxAmount };
}
