-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN "takeout_pack_id" TEXT,
ADD COLUMN "no_takeout_pack" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "online_ordering_settings" ADD COLUMN "default_takeout_pack_id" TEXT;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_takeout_pack_id_fkey" FOREIGN KEY ("takeout_pack_id") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_ordering_settings" ADD CONSTRAINT "online_ordering_settings_default_takeout_pack_id_fkey" FOREIGN KEY ("default_takeout_pack_id") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
