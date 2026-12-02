-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "wrapped_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "customer_wrapped" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_wrapped_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_wrapped_token_key" ON "customer_wrapped"("token");
CREATE UNIQUE INDEX "customer_wrapped_organization_id_customer_id_year_key" ON "customer_wrapped"("organization_id", "customer_id", "year");
CREATE INDEX "customer_wrapped_organization_id_year_idx" ON "customer_wrapped"("organization_id", "year");

-- AddForeignKey
ALTER TABLE "customer_wrapped" ADD CONSTRAINT "customer_wrapped_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_wrapped" ADD CONSTRAINT "customer_wrapped_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
