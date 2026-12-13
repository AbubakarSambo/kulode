ALTER TABLE "online_orders" ADD COLUMN "refund_requested_at" TIMESTAMP(3), ADD COLUMN "refund_error" TEXT;

-- Refunds already waiting may have been made by hand in Paystack, so they are not sent automatically.
UPDATE "online_orders" SET "refund_requested_at" = CURRENT_TIMESTAMP, "refund_error" = 'Waiting from before automatic refunds'
WHERE "status" = 'NEEDS_REVIEW' AND "refunded_at" IS NULL;
