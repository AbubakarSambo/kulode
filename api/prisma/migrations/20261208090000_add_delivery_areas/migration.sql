CREATE TABLE "delivery_areas" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "delivery_areas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "delivery_areas_organization_id_name_key" ON "delivery_areas"("organization_id", "name");

ALTER TABLE "delivery_areas" ADD CONSTRAINT "delivery_areas_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "delivery_area_name" TEXT;
ALTER TABLE "online_orders" ADD COLUMN "delivery_area_name" TEXT;
