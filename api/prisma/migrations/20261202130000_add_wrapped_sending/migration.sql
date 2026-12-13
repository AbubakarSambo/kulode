-- CreateEnum
CREATE TYPE "WrappedSendStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "customer_wrapped"
  ADD COLUMN "send_status" "WrappedSendStatus",
  ADD COLUMN "send_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "queued_at" TIMESTAMP(3),
  ADD COLUMN "next_attempt_at" TIMESTAMP(3),
  ADD COLUMN "sent_at" TIMESTAMP(3),
  ADD COLUMN "send_error" TEXT,
  ADD COLUMN "provider_message_id" TEXT;

-- CreateIndex
CREATE INDEX "customer_wrapped_send_status_next_attempt_at_idx" ON "customer_wrapped"("send_status", "next_attempt_at");
