interface UsdLine {
  quantity: unknown;
  usdUnitPrice?: unknown;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Dollar amount of one order line; 0 for a normal naira line. */
export const usdLineAmount = (line: UsdLine): number =>
  line.usdUnitPrice == null ? 0 : round2(Number(line.usdUnitPrice) * Number(line.quantity));

/** Dollar total of a bill. Shown beside the naira total, never added to it. */
export const usdTotal = (lines: UsdLine[]): number => round2(lines.reduce((sum, l) => sum + usdLineAmount(l), 0));

export const formatUsd = (amount: number): string =>
  `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
