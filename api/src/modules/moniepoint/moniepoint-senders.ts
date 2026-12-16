import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

// Banks send names in capitals. A name that already has small letters is left as it came.
export function toDisplayName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
}

export function parseSender(metaData: unknown) {
  let meta: Record<string, unknown> = {};
  try {
    if (typeof metaData === 'string') meta = JSON.parse(metaData) ?? {};
  } catch {
    // Not JSON: nothing to read a sender from.
  }
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ') : null);
  const senderName = text(meta.customerName);
  const accountNumber = text(meta.customerAccountNumber);
  const bank = text(meta.customerBank);
  const lastFour = accountNumber?.replace(/\D/g, '').slice(-4);
  const payerKey =
    senderName && lastFour?.length === 4 && bank ? [senderName, lastFour, bank].join('|').toLowerCase() : null;
  return { senderName, accountNumber, bank, payerKey };
}

export async function saveSender(
  prisma: PrismaService,
  organizationId: string,
  data: { transactionReference?: string; amount?: unknown; metaData?: unknown },
  source: 'TRANSFER' | 'CARD',
): Promise<void> {
  const amount = Number(data.amount) / 100;
  if (!data.transactionReference || !amount) return;
  await prisma.moniepointSender.createMany({
    data: [{ organizationId, transactionReference: data.transactionReference, source, amount, ...parseSender(data.metaData) }],
    skipDuplicates: true,
  });
}

/**
 * Turns a sender who has paid for an order into a customer and puts them on the orders they paid for that have no
 * customer. Does nothing unless the business has switched it on. Staff's own choice of customer on
 * an order is never replaced.
 */
export async function syncSenderCustomer(prisma: PrismaService, organizationId: string, transactionReference: string): Promise<void> {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { createCustomersFromTransfers: true },
  });
  if (!organization?.createCustomersFromTransfers) return;

  const sender = await prisma.moniepointSender.findFirst({
    where: { organizationId, transactionReference },
    select: { payerKey: true, senderName: true },
  });
  const { payerKey, senderName } = sender ?? {};
  if (!payerKey || !senderName) return;

  await prisma.$transaction(async (tx) => {
    // Two payments from one sender arriving together must not create two customers.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}|${payerKey}`}))`;

    const history = await tx.moniepointSender.findMany({
      where: { organizationId, payerKey },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { transactionReference: true, customerId: true },
    });
    const payments = await tx.payment.findMany({
      where: { organizationId, orderId: { not: null }, moniepointReference: { in: history.map((h) => h.transactionReference) } },
      select: { orderId: true, order: { select: { customerId: true } } },
    });

    let customerId = history.find((h) => h.customerId)?.customerId ?? null;
    if (!customerId) {
      // Money that paid for no order (still waiting for review) makes nobody a customer.
      // And if staff had already named the customer on every one, there's nothing to add.
      if (!payments.some((p) => !p.order?.customerId)) return;
      const customer = await tx.customer.create({
        data: { organizationId, name: toDisplayName(senderName), autoAddedAt: new Date() },
        select: { id: true },
      });
      customerId = customer.id;
    } else {
      // Staff deleted them: keep the link so they aren't added again, and leave orders alone.
      const active = await tx.customer.count({ where: { id: customerId, organizationId, isActive: true } });
      if (!active) return;
    }

    await tx.moniepointSender.updateMany({ where: { organizationId, payerKey, customerId: null }, data: { customerId } });
    await tx.order.updateMany({
      where: {
        organizationId,
        id: { in: payments.map((p) => p.orderId as string) },
        customerId: null,
        status: OrderStatus.CLOSED_PAID,
      },
      data: { customerId },
    });
  });
}
