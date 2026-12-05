-- Owner bulk confirmation of WhatsApp consent (undoable by batch) and customer STOP replies.
ALTER TABLE "customers" ADD COLUMN "message_consent_batch_id" TEXT;
ALTER TABLE "customers" ADD COLUMN "message_opted_out_at" TIMESTAMP(3);
CREATE INDEX "customers_message_consent_batch_id_idx" ON "customers"("message_consent_batch_id");
