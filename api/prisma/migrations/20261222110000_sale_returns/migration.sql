-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'SALE_RETURNED';
ALTER TYPE "StockMovementType" ADD VALUE 'RETURN_WRITTEN_OFF';

-- CreateTable
CREATE TABLE "sale_returns" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "created_by" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "refund_method" TEXT NOT NULL,
    "refund_amount" DECIMAL(12,2) NOT NULL,
    "vat_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "payment_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_return_lines" (
    "id" TEXT NOT NULL,
    "sale_return_id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "inventory_item_id" TEXT,
    "item_name" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "refund_amount" DECIMAL(12,2) NOT NULL,
    "restocked" BOOLEAN NOT NULL,

    CONSTRAINT "sale_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sale_returns_payment_id_key" ON "sale_returns"("payment_id");
CREATE INDEX "sale_returns_organization_id_created_at_idx" ON "sale_returns"("organization_id", "created_at");
CREATE INDEX "sale_returns_order_id_idx" ON "sale_returns"("order_id");
CREATE INDEX "sale_return_lines_sale_return_id_idx" ON "sale_return_lines"("sale_return_id");
CREATE INDEX "sale_return_lines_order_item_id_idx" ON "sale_return_lines"("order_item_id");

-- AddForeignKey
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sale_return_lines" ADD CONSTRAINT "sale_return_lines_sale_return_id_fkey" FOREIGN KEY ("sale_return_id") REFERENCES "sale_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
