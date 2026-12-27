import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { ToolContext } from './diagnose-item-printing';

export const CLOSING_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONIEPOINT_ARTICLE = 'articles/moniepoint-and-transfers.md';
const ORDERS_ARTICLE = 'articles/orders-and-bills.md';

export type OrderClosingFindingCode = 'MONIEPOINT_CLOSED_ORDERS' | 'PAYSTACK_CLOSED_ORDERS' | 'STAFF_CLOSED_ORDERS' | 'WAITING_FOR_PAYMENT';

export type OrderClosingFinding = {
  code: OrderClosingFindingCode;
  severity: 'problem' | 'note' | 'info';
  evidence: Record<string, unknown>;
  fix: string;
  kb: string;
};

export type DiagnoseOrderClosingResult = {
  days: number;
  // Connected, subscribed and with a webhook secret: all three are needed for a payment to arrive.
  moniepointConnected: boolean;
  closedPaid: { total: number; byMoniepoint: number; byPaystackLink: number; byStaff: number };
  waitingForPayment: number;
  findings: OrderClosingFinding[];
};

// Read-only. Why orders close when nobody remembers closing them. No timer closes an order: a payment
// does, and the payment row says whether Tarione recorded it (isAutoRecorded) or a person did. The
// organization comes from the signed-in session, never from the model, and there is no input. Returns
// counts only: no order, customer or staff names.
@Injectable()
export class DiagnoseOrderClosingTool {
  constructor(private prisma: PrismaService) {}

  async run(ctx: ToolContext, now: Date = new Date()): Promise<DiagnoseOrderClosingResult> {
    const { organizationId } = ctx;
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { moniepointBusinessId: true, moniepointWebhookSubscriptionId: true, moniepointWebhookSecretEncrypted: true },
    });
    if (!org) throw new Error('Organization not found');
    const moniepointConnected = !!(org.moniepointBusinessId && org.moniepointWebhookSubscriptionId && org.moniepointWebhookSecretEncrypted);

    // An online order is paid before staff ever see it, so its Paystack payment closes nothing.
    const closed: Prisma.OrderWhereInput = {
      organizationId,
      status: 'CLOSED_PAID',
      closedAt: { gte: new Date(now.getTime() - CLOSING_WINDOW_DAYS * DAY_MS) },
      onlineOrder: { is: null },
    };
    const auto = (method: Prisma.StringFilter): Prisma.OrderWhereInput => ({ ...closed, payments: { some: { isAutoRecorded: true, paymentMethod: method } } });
    const moniepoint = auto({ startsWith: 'MONIEPOINT' });

    const [total, byMoniepoint, byPaystackLink, waitingForPayment, last] = await Promise.all([
      this.prisma.order.count({ where: closed }),
      this.prisma.order.count({ where: moniepoint }),
      this.prisma.order.count({ where: auto({ equals: 'PAYSTACK' }) }),
      this.prisma.order.count({ where: { organizationId, status: 'CLOSED_UNPAID' } }),
      this.prisma.order.findFirst({ where: moniepoint, orderBy: { closedAt: 'desc' }, select: { closedAt: true } }),
    ]);
    const byStaff = Math.max(0, total - byMoniepoint - byPaystackLink);

    const findings: OrderClosingFinding[] = [];
    if (byMoniepoint > 0) {
      findings.push({
        code: 'MONIEPOINT_CLOSED_ORDERS',
        severity: 'info',
        evidence: { orders: byMoniepoint, ofAllClosed: total, days: CLOSING_WINDOW_DAYS, lastAt: last?.closedAt?.toISOString() ?? null },
        fix: 'This is how the Moniepoint connection is meant to work: when a card or transfer payment arrives and exactly one open order owes that amount (within 50 naira), Tarione records it and closes the order. On the Payments page these payments show "auto". Matching is by amount only, so a payment can close the wrong order if only that order owed the amount: if that happened, Tarione has to move it by hand.',
        kb: MONIEPOINT_ARTICLE,
      });
    }
    if (byPaystackLink > 0) {
      findings.push({
        code: 'PAYSTACK_CLOSED_ORDERS',
        severity: 'info',
        evidence: { orders: byPaystackLink, ofAllClosed: total, days: CLOSING_WINDOW_DAYS },
        fix: 'The guest paid the order through Paystack, and the order closed when the payment was confirmed. On the Payments page these payments show "auto".',
        kb: ORDERS_ARTICLE,
      });
    }
    if (waitingForPayment > 0) {
      findings.push({
        code: 'WAITING_FOR_PAYMENT',
        severity: 'note',
        evidence: { ordersNow: waitingForPayment },
        fix: 'These orders show Closed / Unpaid. They are not finished: someone pressed Mark Ready for Payment, or part of the bill was paid. The cashier can still take the payment with Close & Pay.',
        kb: ORDERS_ARTICLE,
      });
    }
    if (total > 0 && byMoniepoint === 0 && byPaystackLink === 0) {
      findings.push({
        code: 'STAFF_CLOSED_ORDERS',
        severity: 'info',
        evidence: { orders: byStaff, days: CLOSING_WINDOW_DAYS, moniepointConnected },
        fix: 'No order was closed automatically in this time: a staff member took the payment on each one. On the Payments page, Recorded By shows who.',
        kb: ORDERS_ARTICLE,
      });
    }

    return { days: CLOSING_WINDOW_DAYS, moniepointConnected, closedPaid: { total, byMoniepoint, byPaystackLink, byStaff }, waitingForPayment, findings };
  }
}

// What a trace keeps: counts and finding codes.
export function summarizeOrderClosing(result: DiagnoseOrderClosingResult) {
  return {
    summary: {
      moniepointConnected: result.moniepointConnected,
      ...result.closedPaid,
      waitingForPayment: result.waitingForPayment,
      findings: result.findings.map((f) => f.code),
    },
    rowCount: result.findings.length,
  };
}
