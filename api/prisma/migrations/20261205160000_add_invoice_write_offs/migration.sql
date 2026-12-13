-- Write off the balance of a disputed or uncollectable invoice, as its own reversible record.
CREATE TYPE "InvoiceWriteOffReason" AS ENUM ('DISPUTED', 'GOODWILL', 'BAD_DEBT', 'OTHER');

ALTER TABLE "invoices" ADD COLUMN "written_off_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE "invoice_write_offs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" "InvoiceWriteOffReason" NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMP(3),
    "reversed_by" TEXT,

    CONSTRAINT "invoice_write_offs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "invoice_write_offs_organization_id_idx" ON "invoice_write_offs"("organization_id");
CREATE INDEX "invoice_write_offs_invoice_id_idx" ON "invoice_write_offs"("invoice_id");

ALTER TABLE "invoice_write_offs" ADD CONSTRAINT "invoice_write_offs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_write_offs" ADD CONSTRAINT "invoice_write_offs_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
