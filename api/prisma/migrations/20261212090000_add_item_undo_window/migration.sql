ALTER TABLE "organizations" ADD COLUMN "item_undo_window_seconds" INTEGER NOT NULL DEFAULT 60;

ALTER TABLE "order_items" ADD COLUMN "added_by" TEXT;
