import { BadRequestException } from '@nestjs/common';
import { parseCsv } from '../../common/csv';
import { zonedDateTime } from '../../common/zoned-date';

export interface ParsedLine {
  reference: string;
  at: Date;
  type: string;
  terminalId: string | null;
  rrn: string | null;
  amount: number;
  credit: number;
  debit: number;
  balanceBefore: number;
  balanceAfter: number;
  charge: number;
  narration: string | null;
  counterparty: string | null;
  institution: string | null;
}

export interface ParsedStatement {
  accountNumber: string;
  accountName: string | null;
  lines: ParsedLine[];
}

// Header text in Moniepoint's CSV export. Columns are found by name, so blank spacer columns and
// reordering don't matter.
const COLUMNS = {
  date: 'Date',
  type: 'Transaction Type',
  status: 'Transaction Status',
  terminalId: 'Terminal ID',
  rrn: 'RRN',
  reference: 'Transaction Ref',
  amount: 'Transaction Amount (NGN)',
  debit: 'Settlement Debit (NGN)',
  credit: 'Settlement Credit (NGN)',
  balanceBefore: 'Balance Before (NGN)',
  balanceAfter: 'Balance After (NGN)',
  charge: 'Charge (NGN)',
  narration: 'Narration',
  counterparty: 'Beneficiary',
  institution: 'Beneficiary Institution',
} as const;

const NOT_THE_EXPORT =
  "This doesn't look like a Moniepoint account statement. Download the statement from Moniepoint as CSV and upload it without changing it.";

function money(value: string): number {
  const n = Number(value.replace(/,/g, '').trim() || 0);
  if (!Number.isFinite(n)) throw new BadRequestException(`The statement has an amount that isn't a number: "${value}"`);
  return n;
}

/** "03/12/2026 0:19:27" (day first), a wall-clock time where the business is. */
function statementTime(value: string, timeZone: string): Date {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) throw new BadRequestException(`The statement has a date we can't read: "${value}"`);
  const [, d, mo, y, h, min, s] = m;
  return zonedDateTime(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`, Number(h), Number(min), Number(s ?? 0), 0, timeZone);
}

export function parseStatement(text: string, timeZone: string): ParsedStatement {
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex((r) => r.includes(COLUMNS.reference) && r.includes(COLUMNS.date));
  if (headerIndex < 0) throw new BadRequestException(NOT_THE_EXPORT);

  const header = rows[headerIndex].map((c) => c.trim());
  const index = Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, header.indexOf(name)])) as Record<
    keyof typeof COLUMNS,
    number
  >;
  if (Object.values(index).some((i) => i < 0)) throw new BadRequestException(NOT_THE_EXPORT);

  const preamble = (label: string) =>
    rows
      .slice(0, headerIndex)
      .find((r) => r[0]?.trim() === label)
      ?.slice(1)
      .find((c) => c.trim())
      ?.trim() ?? null;
  const accountNumber = preamble('Account Number:');
  if (!accountNumber) throw new BadRequestException(NOT_THE_EXPORT);

  const lines: ParsedLine[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const cell = (key: keyof typeof COLUMNS) => (row[index[key]] ?? '').trim();
    const reference = cell('reference');
    // Anything that didn't complete never moved money.
    if (!reference || cell('status').toUpperCase() !== 'COMPLETED') continue;
    lines.push({
      reference,
      at: statementTime(cell('date'), timeZone),
      type: cell('type').toUpperCase(),
      terminalId: cell('terminalId') || null,
      rrn: cell('rrn') || null,
      amount: money(cell('amount')),
      credit: money(cell('credit')),
      debit: money(cell('debit')),
      balanceBefore: money(cell('balanceBefore')),
      balanceAfter: money(cell('balanceAfter')),
      charge: money(cell('charge')),
      narration: cell('narration') || null,
      counterparty: cell('counterparty') || null,
      institution: cell('institution') || null,
    });
  }
  if (lines.length === 0) throw new BadRequestException('The statement has no completed transactions in it.');

  return { accountNumber, accountName: preamble('Account Name:'), lines };
}
