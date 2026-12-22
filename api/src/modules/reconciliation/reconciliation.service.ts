import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { MoniepointStatementLine, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SHIFT_HOURS_SELECT, ShiftHours, businessDateFor, shiftHoursOf, shiftStartFor } from '../../common/shift-hours';
import { addDaysToDate } from '../../common/zoned-date';
import { UpdateStatementLineDto } from './dto';
import { parseStatement } from './statement-parser';
import { Match, QueueRow, Recorded, balanceChain, bareReference, isMoniepointMoney, matchStatement } from './matching';

const MAX_DAYS = 62;
const DEFAULT_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
// How long after close the account's daily transfer to the bank is looked for.
const SWEEP_WINDOW_MS = 6 * 60 * 60 * 1000;
const FEE_NARRATION = /stamp duty|value added tax|\bvat\b|charge|\bfee\b|levy/i;

type Line = ReturnType<typeof toLine>;

function toLine(l: MoniepointStatementLine) {
  return {
    ...l,
    amount: Number(l.amount),
    credit: Number(l.credit),
    debit: Number(l.debit),
    balanceBefore: Number(l.balanceBefore),
    balanceAfter: Number(l.balanceAfter),
    charge: Number(l.charge),
  };
}

const isMoneyIn = (l: Line) => l.credit > 0;
const isFee = (l: Line) => l.debit > 0 && FEE_NARRATION.test(l.narration ?? '');
const isCard = (l: Line) => l.type === 'PURCHASE';
// What left the account, apart from the bank's charge on it. Some lines (auto-save) carry no
// transaction amount, so the debit is the figure to trust.
const paidOut = (l: Line) => l.debit - l.charge;
const sum = <T>(items: T[], value: (item: T) => number) => Math.round(items.reduce((t, i) => t + value(i), 0) * 100) / 100;

/** Complete when the files together run from before the day opened to past its close. */
function coverageOf(uploads: { fromAt: Date; toAt: Date }[], start: Date, end: Date) {
  const touching = uploads.filter((u) => u.fromAt < end && u.toAt >= start).sort((a, b) => a.fromAt.getTime() - b.fromAt.getTime());
  if (touching.length === 0) return 'NOT_UPLOADED' as const;
  let reached = start;
  for (const u of touching) if (u.fromAt <= reached && u.toAt > reached) reached = u.toAt;
  return reached >= end ? ('COMPLETE' as const) : ('PARTIAL' as const);
}

/** The transfer that empties the account after a close: the first one to a bank soon after it. */
function sweepAfter(lines: Line[], close: Date) {
  return lines.find(
    (l) => l.debit > 0 && !isFee(l) && l.institution && l.at >= close && l.at.getTime() < close.getTime() + SWEEP_WINDOW_MS,
  );
}

@Injectable()
export class ReconciliationService {
  constructor(private prisma: PrismaService) {}

  private async hours(organizationId: string): Promise<ShiftHours> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: SHIFT_HOURS_SELECT });
    return shiftHoursOf(org);
  }

  async upload(organizationId: string, userId: string, fileName: string, text: string) {
    const { timezone } = await this.hours(organizationId);
    const statement = parseStatement(text, timezone);

    const other = await this.prisma.moniepointStatementUpload.findFirst({
      where: { organizationId, accountNumber: { not: statement.accountNumber } },
      select: { accountNumber: true },
    });
    if (other) {
      throw new BadRequestException(
        `This statement is for account ${statement.accountNumber}, but earlier uploads are for ${other.accountNumber}. Remove those first if the account has changed.`,
      );
    }

    const times = statement.lines.map((l) => l.at.getTime());
    return this.prisma.$transaction(
      async (tx) => {
        const upload = await tx.moniepointStatementUpload.create({
          data: {
            organizationId,
            uploadedById: userId,
            fileName,
            accountNumber: statement.accountNumber,
            accountName: statement.accountName,
            fromAt: new Date(Math.min(...times)),
            toAt: new Date(Math.max(...times)),
            lineCount: statement.lines.length,
            newLineCount: 0,
          },
        });
        const { count } = await tx.moniepointStatementLine.createMany({
          data: statement.lines.map((l) => ({ ...l, organizationId, uploadId: upload.id })),
          skipDuplicates: true,
        });
        return tx.moniepointStatementUpload.update({ where: { id: upload.id }, data: { newLineCount: count } });
      },
      { timeout: 30_000 },
    );
  }

  listUploads(organizationId: string) {
    return this.prisma.moniepointStatementUpload.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async removeUpload(organizationId: string, id: string) {
    const { count } = await this.prisma.moniepointStatementUpload.deleteMany({ where: { id, organizationId } });
    if (!count) throw new NotFoundException('Upload not found');
    return { success: true };
  }

  /** Everything needed to reconcile the business dates from..to, loaded and matched once. */
  private async load(organizationId: string, from: string, to: string, shift: ShiftHours) {
    const start = shiftStartFor(from, shift);
    const end = shiftStartFor(addDaysToDate(to, 1), shift);
    // A day either side, so a sale recorded just across a close still finds its money.
    const around = { gte: new Date(start.getTime() - DAY_MS), lt: new Date(end.getTime() + DAY_MS) };

    const lines = (
      await this.prisma.moniepointStatementLine.findMany({
        where: { organizationId, at: around },
        orderBy: { at: 'asc' },
      })
    ).map(toLine);
    const moneyIn = lines.filter(isMoneyIn);
    const references = moneyIn.map((l) => bareReference(l.reference));
    const chosen = moneyIn.flatMap((l) => l.matchedPaymentId ?? []);

    const [payments, topups, queue, uploads] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          organizationId,
          OR: [{ createdAt: around }, { moniepointReference: { in: references } }, { id: { in: chosen } }],
        },
        select: {
          id: true,
          amount: true,
          paymentMethod: true,
          moniepointReference: true,
          createdAt: true,
          order: { select: { table: { select: { name: true } }, source: true } },
        },
      }),
      this.prisma.walletTransaction.findMany({
        where: {
          organizationId,
          type: 'TOPUP',
          paymentMethod: { in: ['BANK_TRANSFER', 'CARD'] },
          OR: [{ createdAt: around }, { reference: { in: references } }],
        },
        select: { id: true, amount: true, paymentMethod: true, reference: true, createdAt: true, customer: { select: { name: true } } },
      }),
      this.prisma.moniepointUnreconciledTransfer.findMany({
        where: { organizationId, transactionReference: { in: references } },
        select: { transactionReference: true, status: true },
      }),
      this.prisma.moniepointStatementUpload.findMany({ where: { organizationId }, select: { fromAt: true, toAt: true } }),
    ]);

    const recorded: Recorded[] = [
      ...payments
        .filter((p) => p.moniepointReference || isMoniepointMoney(p.paymentMethod))
        .map((p) => ({
          id: p.id,
          kind: 'payment' as const,
          amount: Number(p.amount),
          at: p.createdAt,
          method: p.paymentMethod,
          reference: p.moniepointReference,
          label: p.order ? (p.order.table?.name ?? p.order.source) : 'Invoice payment',
        })),
      ...topups.map((t) => ({
        id: t.id,
        kind: 'topup' as const,
        amount: Number(t.amount),
        at: t.createdAt,
        method: t.paymentMethod ?? '',
        // A reference typed by a cashier is not Moniepoint's, so it mustn't stop an amount match.
        reference: t.reference && references.includes(bareReference(t.reference)) ? t.reference : null,
        label: `Wallet top-up: ${t.customer.name}`,
      })),
    ];
    const queueRows = queue.map((q) => ({ reference: q.transactionReference!, status: q.status })) as QueueRow[];

    return { lines, recorded, uploads, ...matchStatement(moneyIn, recorded, queueRows) };
  }

  private day(date: string, shift: ShiftHours, data: Awaited<ReturnType<ReconciliationService['load']>>) {
    const start = shiftStartFor(date, shift);
    const end = shiftStartFor(addDaysToDate(date, 1), shift);
    const within = (at: Date) => at >= start && at < end;

    const lines = data.lines.filter((l) => within(l.at));
    const moneyIn = lines.filter(isMoneyIn);
    const recorded = data.recorded.filter((r) => within(r.at));
    const match = (l: Line) => data.matches.get(l.id) as Match;

    const needsAttention = moneyIn.filter((l) => ['unmatched', 'choose'].includes(match(l).status));
    const notOnStatement = recorded.filter((r) => !data.claimed(r));
    const coverage = coverageOf(data.uploads, start, end);

    return {
      start,
      end,
      lines,
      moneyIn,
      recorded,
      needsAttention,
      notOnStatement,
      match,
      summary: {
        date,
        coverage,
        recorded: sum(recorded, (r) => r.amount),
        received: sum(moneyIn, (l) => l.amount),
        difference: sum(moneyIn, (l) => l.amount) - sum(recorded, (r) => r.amount),
        needsAttention: needsAttention.length,
        notOnStatement: coverage === 'NOT_UPLOADED' ? 0 : notOnStatement.length,
        hasGap: balanceChain(lines).hasGap,
      },
    };
  }

  async days(organizationId: string, from?: string, to?: string) {
    const shift = await this.hours(organizationId);
    const last = to ?? businessDateFor(new Date(), shift);
    let first = from ?? addDaysToDate(last, -(DEFAULT_DAYS - 1));
    if (first > last) throw new BadRequestException('The first date is after the last one.');
    if (first < addDaysToDate(last, -(MAX_DAYS - 1))) first = addDaysToDate(last, -(MAX_DAYS - 1));

    const data = await this.load(organizationId, first, last, shift);
    const days = [];
    for (let date = last; date >= first; date = addDaysToDate(date, -1)) days.push(this.day(date, shift, data).summary);
    return days;
  }

  async dayDetail(organizationId: string, date: string) {
    const shift = await this.hours(organizationId);
    const data = await this.load(organizationId, date, date, shift);
    const { start, end, lines, moneyIn, recorded, needsAttention, notOnStatement, match, summary } = this.day(date, shift, data);
    const names = await this.prisma.moniepointTerminal.findMany({ where: { organizationId } });
    const terminalName = (id: string) => names.find((t) => t.terminalId === id)?.name ?? null;

    const totals = (items: Line[]) => ({
      count: items.length,
      amount: sum(items, (l) => l.amount),
      matched: sum(
        items.filter((l) => match(l).status === 'matched'),
        (l) => l.amount,
      ),
    });
    const terminals = [...new Set(moneyIn.map((l) => l.terminalId))].map((terminalId) => {
      const mine = moneyIn.filter((l) => l.terminalId === terminalId);
      return { terminalId, name: terminalId ? terminalName(terminalId) : null, charges: sum(mine, (l) => l.charge), ...totals(mine) };
    });

    const { opening, closing } = balanceChain(lines);
    const fees = lines.filter(isFee);
    // The drop that falls inside this day belongs to the day before, so it is shown apart.
    const previous = sweepAfter(lines, start);
    const out = lines.filter((l) => l.debit > 0 && !isFee(l) && l !== previous);
    const describe = (l: Line) => ({ id: l.id, at: l.at, amount: sum([l], paidOut), to: l.institution ?? l.counterparty, narration: l.narration });
    const sweep = sweepAfter(data.lines, end);

    return {
      ...summary,
      start,
      end,
      byType: { card: totals(moneyIn.filter(isCard)), transfer: totals(moneyIn.filter((l) => !isCard(l))) },
      terminals,
      account: {
        opening: Math.round((opening - (previous?.debit ?? 0)) * 100) / 100,
        previousSweep: previous ? describe(previous) : null,
        moneyIn: sum(moneyIn, (l) => l.amount),
        charges: sum([...lines.filter((l) => l !== previous), ...fees.map((l) => ({ ...l, charge: paidOut(l) }))], (l) => l.charge),
        moneyOut: sum(out, paidOut),
        closing,
        outgoing: out.map(describe),
        sweep: sweep ? { ...describe(sweep), leftInAccount: sweep.balanceAfter } : null,
      },
      toSortOut: needsAttention.map((l) => {
        const m = match(l);
        return {
          id: l.id,
          at: l.at,
          amount: l.amount,
          card: isCard(l),
          terminalId: l.terminalId,
          from: l.narration,
          inQueue: m.status === 'unmatched' && m.inQueue,
          candidates: m.status === 'choose' ? m.candidates : [],
        };
      }),
      missingSales: summary.coverage === 'NOT_UPLOADED' ? [] : notOnStatement,
      lines: moneyIn.map((l) => {
        const m = match(l);
        return {
          id: l.id,
          at: l.at,
          amount: l.amount,
          charge: l.charge,
          card: isCard(l),
          terminalId: l.terminalId,
          rrn: l.rrn,
          status: m.status,
          matchedBy: m.status === 'matched' ? m.by : null,
          matchedTo: m.status === 'matched' ? (m.recorded?.label ?? 'Resolved in Unreconciled Transfers') : m.status === 'explained' ? m.reason : null,
          // What a person decided, and so can undo.
          canUndo: !!(l.note || l.matchedPaymentId),
        };
      }),
    };
  }

  private async moneyInLine(organizationId: string, id: string) {
    const line = await this.prisma.moniepointStatementLine.findFirst({ where: { id, organizationId } });
    if (!line || !(Number(line.credit) > 0)) throw new NotFoundException('Statement line not found');
    return line;
  }

  async updateLine(organizationId: string, userId: string, id: string, dto: UpdateStatementLineDto) {
    await this.moneyInLine(organizationId, id);
    if (dto.paymentId) {
      const payment = await this.prisma.payment.findFirst({ where: { id: dto.paymentId, organizationId }, select: { id: true } });
      if (!payment) throw new NotFoundException('Payment not found');
    }
    try {
      await this.prisma.moniepointStatementLine.updateMany({
        where: { id, organizationId },
        data: {
          ...(dto.paymentId !== undefined && { matchedPaymentId: dto.paymentId }),
          ...(dto.note !== undefined && { note: dto.note }),
          resolvedById: userId,
          resolvedAt: new Date(),
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new BadRequestException('That payment is already matched to another statement line.');
      }
      throw err;
    }
    return { success: true };
  }

  /** Money that never notified Tarione: put it where it can be applied to an order or a wallet. */
  async sendToQueue(organizationId: string, id: string) {
    const line = await this.moneyInLine(organizationId, id);
    const transactionReference = bareReference(line.reference);
    const [payment, queued] = await Promise.all([
      this.prisma.payment.findFirst({ where: { organizationId, moniepointReference: transactionReference }, select: { id: true } }),
      this.prisma.moniepointUnreconciledTransfer.findFirst({ where: { organizationId, transactionReference }, select: { id: true } }),
    ]);
    if (payment || queued) throw new BadRequestException('Tarione already has this transaction.');

    // The same claim a notification takes, so one arriving at this moment can't record it twice.
    const claim = await this.prisma.moniepointReferenceClaim.createMany({
      data: [{ organizationId, reference: transactionReference }],
      skipDuplicates: true,
    });
    if (!claim.count) throw new BadRequestException('Tarione is already processing this transaction. Try again in a few minutes.');

    await this.prisma.moniepointUnreconciledTransfer.create({
      data: {
        organizationId,
        amount: line.amount,
        transactionReference,
        source: line.type === 'PURCHASE' ? 'CARD' : 'TRANSFER',
        senderMetadata: line.narration ? { narration: line.narration } : undefined,
        matchReason: 'Added from an uploaded statement',
      },
    });
    return { success: true };
  }

  async nameTerminal(organizationId: string, terminalId: string, name: string) {
    return this.prisma.moniepointTerminal.upsert({
      where: { organizationId_terminalId: { organizationId, terminalId } },
      create: { organizationId, terminalId, name },
      update: { name },
    });
  }
}
