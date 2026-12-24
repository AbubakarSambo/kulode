ALTER TABLE "orders" ADD COLUMN "duplicate_of_id" TEXT,
ADD COLUMN "duplicate_voided_at" TIMESTAMP(3),
ADD COLUMN "voided_payments" JSONB;

ALTER TABLE "orders" ADD CONSTRAINT "orders_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "orders_duplicate_of_id_idx" ON "orders"("duplicate_of_id");
