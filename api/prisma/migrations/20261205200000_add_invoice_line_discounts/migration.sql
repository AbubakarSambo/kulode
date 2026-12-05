-- Optional discount per invoice line. Existing lines get no discount, so their amounts are unchanged.
ALTER TABLE "invoice_items" ADD COLUMN "discount_type" TEXT;
ALTER TABLE "invoice_items" ADD COLUMN "discount_value" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "invoice_items" ADD COLUMN "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;
