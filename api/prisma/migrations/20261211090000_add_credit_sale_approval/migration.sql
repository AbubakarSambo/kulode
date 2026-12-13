ALTER TABLE "organizations" ADD COLUMN "credit_sale_approval" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "wallet_transactions" ADD COLUMN "approved_by" TEXT;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
