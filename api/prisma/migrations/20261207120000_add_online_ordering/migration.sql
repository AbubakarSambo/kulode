-- CreateEnum
CREATE TYPE "OnlineOrderStatus" AS ENUM ('AWAITING_PAYMENT', 'PAID', 'EXPIRED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "OnlineFulfilment" AS ENUM ('PICKUP', 'DELIVERY');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "online_ordering_settings" (
    "organization_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "actor_user_id" TEXT NOT NULL,
    "pickup_enabled" BOOLEAN NOT NULL DEFAULT true,
    "delivery_enabled" BOOLEAN NOT NULL DEFAULT false,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "opens_at" TEXT NOT NULL DEFAULT '00:00',
    "closes_at" TEXT NOT NULL DEFAULT '23:59',
    "apply_service_charge" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_ordering_settings_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "online_orders" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "client_request_id" TEXT NOT NULL,
    "status" "OnlineOrderStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "fulfilment" "OnlineFulfilment" NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "address" TEXT,
    "notes" TEXT,
    "source" TEXT,
    "items" JSONB NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "vat_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "entertainment_tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "service_charge_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "vat_applied" BOOLEAN NOT NULL DEFAULT false,
    "entertainment_tax_applied" BOOLEAN NOT NULL DEFAULT false,
    "service_charge_applied" BOOLEAN NOT NULL DEFAULT false,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "charge_amount" DECIMAL(12,2) NOT NULL,
    "payment_url" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "last_checked_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "paid_amount" DECIMAL(12,2),
    "review_reason" TEXT,
    "order_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_reference_key" ON "online_orders"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_order_id_key" ON "online_orders"("order_id");

-- CreateIndex
CREATE INDEX "online_orders_organization_id_created_at_idx" ON "online_orders"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "online_orders_status_created_at_idx" ON "online_orders"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_organization_id_client_request_id_key" ON "online_orders"("organization_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "online_ordering_settings" ADD CONSTRAINT "online_ordering_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

