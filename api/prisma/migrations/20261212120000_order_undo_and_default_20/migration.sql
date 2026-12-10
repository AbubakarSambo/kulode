ALTER TABLE "organizations" ALTER COLUMN "item_undo_window_seconds" SET DEFAULT 20;
-- Nobody chose the 60 second default shipped a day ago; bring those orgs to the new default.
UPDATE "organizations" SET "item_undo_window_seconds" = 20 WHERE "item_undo_window_seconds" = 60;

ALTER TABLE "orders" ADD COLUMN "cancel_undone" BOOLEAN NOT NULL DEFAULT false;
