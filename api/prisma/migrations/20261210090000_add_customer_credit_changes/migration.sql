CREATE TABLE "customer_credit_changes" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "previous_limit" DECIMAL(12,2) NOT NULL,
    "new_limit" DECIMAL(12,2) NOT NULL,
    "changed_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_credit_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_credit_changes_organization_id_idx" ON "customer_credit_changes"("organization_id");
CREATE INDEX "customer_credit_changes_customer_id_created_at_idx" ON "customer_credit_changes"("customer_id", "created_at");

ALTER TABLE "customer_credit_changes" ADD CONSTRAINT "customer_credit_changes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_credit_changes" ADD CONSTRAINT "customer_credit_changes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_credit_changes" ADD CONSTRAINT "customer_credit_changes_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
