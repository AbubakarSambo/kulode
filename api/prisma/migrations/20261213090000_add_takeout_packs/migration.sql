-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "takeout_pack_id" TEXT;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_takeout_pack_id_fkey" FOREIGN KEY ("takeout_pack_id") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
