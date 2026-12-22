// Pure matching of statement lines to what Tarione recorded. It is worked out each time it is read
// and never stored, so a late notification or a payment fixed afterwards shows up by itself.

export const MATCH_WINDOW_MS = 60 * 60 * 1000;
const AMOUNT_TOLERANCE = 1; // ₦

/** Money recorded in Tarione that should be in the Moniepoint account: a payment or a wallet top-up. */
export interface Recorded {
  id: string;
  kind: 'payment' | 'topup';
  amount: number;
  at: Date;
  method: string;
  reference: string | null;
  label: string;
}

export interface MatchLine {
  id: string;
  reference: string;
  at: Date;
  amount: number;
  matchedPaymentId: string | null;
  note: string | null;
}

export interface QueueRow {
  reference: string;
  status: 'PENDING_REVIEW' | 'RESOLVED' | 'IGNORED';
}

export type Match =
  | { status: 'matched'; by: 'reference' | 'amount_time' | 'person' | 'queue'; recorded: Recorded | null }
  | { status: 'explained'; reason: string }
  | { status: 'choose'; candidates: Recorded[] }
  | { status: 'unmatched'; inQueue: boolean };

/** Statement references carry a suffix (_BUSINESS_CREDIT_0) that the notification's doesn't. */
export const bareReference = (reference: string) => reference.replace(/_(BUSINESS_)?(CREDIT|DEBIT)_\d+$/, '');

const key = (r: Recorded) => `${r.kind}:${r.id}`;

export function matchStatement(lines: MatchLine[], recorded: Recorded[], queue: QueueRow[]) {
  const matches = new Map<string, Match>();
  const claimed = new Set<string>();
  const claim = (line: MatchLine, by: 'reference' | 'amount_time' | 'person', r: Recorded) => {
    claimed.add(key(r));
    matches.set(line.id, { status: 'matched', by, recorded: r });
  };

  const byPaymentId = new Map(recorded.filter((r) => r.kind === 'payment').map((r) => [r.id, r]));
  const byReference = new Map(recorded.filter((r) => r.reference).map((r) => [bareReference(r.reference!), r]));
  const queueByReference = new Map(queue.map((q) => [bareReference(q.reference), q]));

  // What is certain goes first, so a guess can never take a payment that has a proper owner.
  for (const line of lines) {
    const chosen = line.matchedPaymentId ? byPaymentId.get(line.matchedPaymentId) : undefined;
    if (chosen) claim(line, 'person', chosen);
  }
  for (const line of lines) {
    if (matches.has(line.id)) continue;
    const found = byReference.get(bareReference(line.reference));
    if (found && !claimed.has(key(found))) claim(line, 'reference', found);
  }

  const open: MatchLine[] = [];
  for (const line of lines) {
    if (matches.has(line.id)) continue;
    const queued = queueByReference.get(bareReference(line.reference));
    if (line.note) matches.set(line.id, { status: 'explained', reason: line.note });
    else if (queued?.status === 'IGNORED') matches.set(line.id, { status: 'explained', reason: 'Ignored in Unreconciled Transfers' });
    else if (queued?.status === 'RESOLVED') matches.set(line.id, { status: 'matched', by: 'queue', recorded: null });
    else open.push(line);
  }

  // Sales closed by hand carry no reference: same amount, recorded close to when the money arrived.
  // Only a pair that fits nothing else is taken without asking.
  const free = recorded.filter((r) => !r.reference && !claimed.has(key(r)));
  const fits = (line: MatchLine, r: Recorded) =>
    Math.abs(line.amount - r.amount) <= AMOUNT_TOLERANCE && Math.abs(line.at.getTime() - r.at.getTime()) <= MATCH_WINDOW_MS;
  const candidates = new Map(open.map((l) => [l.id, free.filter((r) => fits(l, r))]));
  for (const line of open) {
    const [only, ...others] = candidates.get(line.id)!;
    if (only && others.length === 0 && open.filter((l) => fits(l, only)).length === 1) claim(line, 'amount_time', only);
  }
  for (const line of open) {
    if (matches.has(line.id)) continue;
    const left = candidates.get(line.id)!.filter((r) => !claimed.has(key(r)));
    matches.set(
      line.id,
      left.length
        ? { status: 'choose', candidates: left }
        : { status: 'unmatched', inQueue: queueByReference.has(bareReference(line.reference)) },
    );
  }

  return { matches, claimed: (r: Recorded) => claimed.has(key(r)) };
}

/** Whether a payment type's money lands in the Moniepoint account, going by its name. */
export function isMoniepointMoney(method: string): boolean {
  const m = method.toUpperCase();
  if (['PAYSTACK', 'WALLET', 'NO_CHARGE', 'CASH', 'OTHER'].includes(m)) return false;
  return /MONI|\(MP\)|TRANSFER|CARD|\bPOS\b|_POS\b/.test(m);
}

export interface BalanceLine {
  balanceBefore: number;
  balanceAfter: number;
}

/**
 * Where the account opened and closed over these lines, however they are ordered. Each line starts at
 * the balance another one ended on; more than one line with no predecessor means lines are missing.
 */
export function balanceChain(lines: BalanceLine[]) {
  const ends = new Map<string, number>();
  for (const l of lines) ends.set(l.balanceAfter.toFixed(2), (ends.get(l.balanceAfter.toFixed(2)) ?? 0) + 1);
  const starts: number[] = [];
  for (const l of lines) {
    const k = l.balanceBefore.toFixed(2);
    const n = ends.get(k) ?? 0;
    if (n > 0) ends.set(k, n - 1);
    else starts.push(l.balanceBefore);
  }
  const closing = [...ends].find(([, n]) => n > 0)?.[0];
  return {
    opening: starts[0] ?? lines[0]?.balanceBefore ?? 0,
    closing: closing !== undefined ? Number(closing) : (lines[lines.length - 1]?.balanceAfter ?? 0),
    hasGap: starts.length > 1,
  };
}
