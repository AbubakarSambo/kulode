-- AlterTable
ALTER TABLE "online_ordering_settings" ADD COLUMN "alert_phone" TEXT;

-- AlterTable
ALTER TABLE "online_orders" ADD COLUMN     "accepted_at" TIMESTAMP(3),
ADD COLUMN     "accepted_by_id" TEXT,
ADD COLUMN     "ready_at" TIMESTAMP(3),
ADD COLUMN     "manager_alerted_at" TIMESTAMP(3),
ADD COLUMN     "refunded_at" TIMESTAMP(3),
ADD COLUMN     "refunded_by_id" TEXT;

-- Orders paid before there was anything to accept are not waiting on anyone.
UPDATE "online_orders" SET "accepted_at" = "paid_at" WHERE "status" = 'PAID';
