import { MatchLine, Recorded, balanceChain, isMoniepointMoney, matchStatement } from './matching';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 3, 12, minutes));
const line = (id: string, amount: number, minutes = 0, extra: Partial<MatchLine> = {}): MatchLine => ({
  id,
  reference: `REF-${id}_BUSINESS_CREDIT_0`,
  at: at(minutes),
  amount,
  matchedPaymentId: null,
  note: null,
  ...extra,
});
const paid = (id: string, amount: number, minutes = 0, reference: string | null = null): Recorded => ({
  id,
  kind: 'payment',
  amount,
  at: at(minutes),
  method: 'Card (MP)',
  reference,
  label: id,
});

describe('matchStatement', () => {
  it("matches a notified sale by reference, ignoring the statement's suffix", () => {
    const { matches, claimed } = matchStatement([line('a', 500, 0)], [paid('p', 500, 300, 'REF-a')], []);
    expect(matches.get('a')).toMatchObject({ status: 'matched', by: 'reference' });
    expect(claimed(paid('p', 500))).toBe(true);
  });

  it('takes a hand-closed sale only when the pair fits nothing else', () => {
    const { matches } = matchStatement([line('a', 500, 0)], [paid('p', 500, 10)], []);
    expect(matches.get('a')).toMatchObject({ status: 'matched', by: 'amount_time' });
  });

  it('asks when two sales fit, or two lines want the same sale', () => {
    const twoSales = matchStatement([line('a', 500)], [paid('p', 500, 1), paid('q', 500, 2)], []);
    expect(twoSales.matches.get('a')).toMatchObject({ status: 'choose' });

    const twoLines = matchStatement([line('a', 500), line('b', 500, 1)], [paid('p', 500, 2)], []);
    expect(twoLines.matches.get('a')?.status).toBe('choose');
    expect(twoLines.matches.get('b')?.status).toBe('choose');
    expect(twoLines.claimed(paid('p', 500))).toBe(false);
  });

  it('never guesses a sale that already belongs to another transaction, or one hours away', () => {
    const { matches } = matchStatement([line('a', 500), line('b', 900)], [paid('p', 500, 0, 'OTHER'), paid('q', 900, 61)], []);
    expect(matches.get('a')?.status).toBe('unmatched');
    expect(matches.get('b')?.status).toBe('unmatched');
  });

  it("keeps a person's choice and note, and follows the unreconciled queue", () => {
    const { matches } = matchStatement(
      [line('a', 500, 0, { matchedPaymentId: 'q' }), line('b', 700, 0, { note: 'Owner deposit' }), line('c', 800), line('d', 900)],
      [paid('p', 500), paid('q', 500)],
      [
        { reference: 'REF-c', status: 'IGNORED' },
        { reference: 'REF-d', status: 'PENDING_REVIEW' },
      ],
    );
    expect(matches.get('a')).toMatchObject({ by: 'person', recorded: { id: 'q' } });
    expect(matches.get('b')).toEqual({ status: 'explained', reason: 'Owner deposit' });
    expect(matches.get('c')?.status).toBe('explained');
    expect(matches.get('d')).toEqual({ status: 'unmatched', inQueue: true });
  });
});

describe('isMoniepointMoney', () => {
  it('counts card and transfer types however the business names them', () => {
    for (const m of ['MONIEPOINT_POS', 'MONIEPOINT_TRANSFER', 'Monipoint Transfer', 'Card (MP)', 'Bank Transfer', 'POS']) {
      expect(isMoniepointMoney(m)).toBe(true);
    }
    for (const m of ['Cash', 'WALLET', 'PAYSTACK', 'NO_CHARGE', 'LR Complimentary']) expect(isMoniepointMoney(m)).toBe(false);
  });
});

describe('balanceChain', () => {
  const l = (balanceBefore: number, balanceAfter: number) => ({ balanceBefore, balanceAfter });

  it('finds where the account opened and closed, whatever order same-second lines come in', () => {
    expect(balanceChain([l(10, 30), l(35, 40), l(30, 35)])).toEqual({ opening: 10, closing: 40, hasGap: false });
  });

  it('notices a missing line', () => {
    expect(balanceChain([l(10, 30), l(35, 40)]).hasGap).toBe(true);
  });
});
