-- AlterTable
ALTER TABLE "users" ADD COLUMN "is_platform_manager" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "org_setups" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "manager_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_created" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invited_at" TIMESTAMP(3),
    "access_expires_at" TIMESTAMP(3),
    "access_ended_at" TIMESTAMP(3),
    "access_ended_by" TEXT,

    CONSTRAINT "org_setups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "org_setups_organization_id_key" ON "org_setups"("organization_id");
CREATE INDEX "org_setups_manager_id_idx" ON "org_setups"("manager_id");
CREATE INDEX "org_setups_owner_id_idx" ON "org_setups"("owner_id");

-- AddForeignKey
ALTER TABLE "org_setups" ADD CONSTRAINT "org_setups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "org_setups" ADD CONSTRAINT "org_setups_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "org_setups" ADD CONSTRAINT "org_setups_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
