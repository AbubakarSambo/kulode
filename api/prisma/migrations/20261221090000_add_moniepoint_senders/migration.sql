ALTER TABLE "customers" ADD COLUMN "auto_added_at" TIMESTAMP(3);
ALTER TABLE "organizations" ADD COLUMN "create_customers_from_transfers" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "moniepoint_senders" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "transaction_reference" TEXT NOT NULL,
    "source" "MoniepointUnreconciledTransferSource" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "sender_name" TEXT,
    "account_number" TEXT,
    "bank" TEXT,
    "payer_key" TEXT,
    "customer_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moniepoint_senders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "moniepoint_senders_organization_id_transaction_reference_key" ON "moniepoint_senders"("organization_id", "transaction_reference");
CREATE INDEX "moniepoint_senders_organization_id_payer_key_idx" ON "moniepoint_senders"("organization_id", "payer_key");

ALTER TABLE "moniepoint_senders" ADD CONSTRAINT "moniepoint_senders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "moniepoint_senders" ADD CONSTRAINT "moniepoint_senders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
