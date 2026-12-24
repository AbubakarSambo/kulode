import { Prisma } from '@prisma/client';

/** Gives rewards back (to AVAILABLE) when the line they were redeemed on is removed or its order is voided. */
export async function restoreRewards(tx: Prisma.TransactionClient, where: Prisma.OrderItemWhereInput) {
  const lines = await tx.orderItem.findMany({ where: { ...where, loyaltyRewardId: { not: null } }, select: { id: true, loyaltyRewardId: true } });
  if (lines.length === 0) return;
  const rewardIds = lines.map((l) => l.loyaltyRewardId as string);
  await tx.loyaltyReward.updateMany({
    where: { id: { in: rewardIds }, status: 'REDEEMED' },
    data: {
      status: 'AVAILABLE',
      redeemedOrderId: null,
      redeemedMenuItemId: null,
      redeemedById: null,
      redeemedAt: null,
      redeemedMenuPrice: null,
      redeemedFoodCost: null,
    },
  });
  // Free the link so the same reward can be redeemed again on another order.
  await tx.orderItem.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { loyaltyRewardId: null } });
}
