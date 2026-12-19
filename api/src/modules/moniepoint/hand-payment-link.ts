import { Prisma } from '@prisma/client';
import { classifyPaymentMethod } from '../../common/payment-method-kind';

// A Moniepoint payment that matches no open order is linked to an order staff already closed by hand
// for the same amount, if that hand payment was recorded at most this long before the webhook
// arrived. From one busy restaurant's data (22 Nov – 13 Dec 2026): of 373 hand-recorded Moniepoint
// payments, 20 had their webhook arrive within 10 minutes (14 within 5), none between 10 and 30
// minutes, and the few later same-amount payments occurred at the rate chance would give (same
// search three days earlier). 15 minutes covers the real ones with a margin; wider would start
// pairing other guests' payments. The same window is used the other way round (see
// linkHandPaymentToWaitingTransfer): a webhook that came first and waits in Unreconciled Transfers.
export const LATE_WEBHOOK_LINK_WINDOW_MS = 15 * 60 * 1000;

// Payment methods that are never a person recording Moniepoint money by hand.
export const NOT_HAND_RECORDED_METHODS = ['MONIEPOINT_POS', 'MONIEPOINT_TRANSFER', 'PAYSTACK', 'WALLET', 'NO_CHARGE'];

type MoniepointSource = 'TRANSFER' | 'CARD';

/**
 * Moniepoint is the record of how the money arrived, so when it confirms a payment staff recorded by
 * hand, a hand method that says otherwise is replaced: Cash for a transfer or a card, "Card (MP)" for a
 * transfer, "Bank Transfer" for a card. Returns the reserved Moniepoint method to store, or null to
 * leave the payment as the cashier recorded it: the method already agrees (including the business's own
 * "Moniepoint transfer" type, kept so their reports still group it), the name is one we can't read as
 * cash, card or transfer, or the type is a complimentary one (no money should have come in at all).
 */
export async function moniepointMethodToCorrectTo(
  db: Pick<Prisma.TransactionClient, 'paymentType'>,
  organizationId: string,
  handMethod: string,
  source: MoniepointSource,
): Promise<string | null> {
  const handKind = classifyPaymentMethod(handMethod);
  const moniepointKind = source === 'CARD' ? 'card' : 'transfer';
  const disagrees = handKind === 'cash' || ((handKind === 'card' || handKind === 'transfer') && handKind !== moniepointKind);
  if (!disagrees) return null;
  const type = await db.paymentType.findFirst({ where: { organizationId, name: handMethod }, select: { isComplimentary: true } });
  if (type?.isComplimentary) return null;
  return source === 'CARD' ? 'MONIEPOINT_POS' : 'MONIEPOINT_TRANSFER';
}

/**
 * The other order of events: Moniepoint's webhook arrived first and no open order owed that amount
 * yet, so it went to Unreconciled Transfers as "No matching order"; a moment later the cashier
 * records the same amount by hand (as "Moniepoint transfer", "Card (MP)" or whatever the business
 * calls it). Called inside the transaction that records the hand payment: if exactly one waiting
 * transfer of that amount (within ₦1) arrived in the last LATE_WEBHOOK_LINK_WINDOW_MS, it is
 * resolved against this order and its Moniepoint reference is stamped on the hand payment. Nothing
 * is added to the order. Returns the linked transfer, or null when there is no single fit (the
 * transfer then stays in the queue for a person, as before).
 *
 * Only plain "No matching order" transfers are considered: "Ambiguous" ones name open orders a
 * person is meant to choose between.
 */
export async function linkHandPaymentToWaitingTransfer(
  tx: Prisma.TransactionClient,
  payment: { id: string; organizationId: string; orderId: string; amount: Prisma.Decimal | number; paymentMethod: string; createdAt: Date },
): Promise<{ transferId: string; transactionReference: string | null; paymentMethod: string } | null> {
  if (NOT_HAND_RECORDED_METHODS.includes(payment.paymentMethod)) return null;
  const amount = Number(payment.amount);

  const waiting = await tx.moniepointUnreconciledTransfer.findMany({
    where: {
      organizationId: payment.organizationId,
      status: 'PENDING_REVIEW',
      matchReason: 'No matching order',
      amount: { gte: amount - 1, lte: amount + 1 },
      createdAt: { gte: new Date(payment.createdAt.getTime() - LATE_WEBHOOK_LINK_WINDOW_MS) },
    },
    select: { id: true, transactionReference: true, source: true },
    take: 2,
  });
  if (waiting.length !== 1) return null;
  const transfer = waiting[0];
  const corrected = await moniepointMethodToCorrectTo(tx, payment.organizationId, payment.paymentMethod, transfer.source);

  // Claim the transfer, so a person resolving it at the same moment, or a second hand payment of
  // the same amount, can't take it twice.
  const claimed = await tx.moniepointUnreconciledTransfer.updateMany({
    where: { id: transfer.id, status: 'PENDING_REVIEW' },
    data: {
      status: 'RESOLVED',
      resolutionType: 'ORDER',
      resolvedOrderId: payment.orderId,
      resolvedAt: new Date(),
      resolutionNotes: `Order was closed by hand (${payment.paymentMethod}) after this payment arrived; linked automatically, nothing added` +
        (corrected ? `. Moniepoint says this came in by ${corrected === 'MONIEPOINT_POS' ? 'card' : 'transfer'}, so the payment was changed from ${payment.paymentMethod}` : ''),
    },
  });
  if (claimed.count === 0) return null;

  await tx.payment.update({
    where: { id: payment.id },
    data: {
      moniepointReference: transfer.transactionReference ?? `linked:${Date.now()}`,
      ...(corrected ? { paymentMethod: corrected, originalPaymentMethod: payment.paymentMethod } : {}),
    },
  });
  return { transferId: transfer.id, transactionReference: transfer.transactionReference, paymentMethod: corrected ?? payment.paymentMethod };
}
