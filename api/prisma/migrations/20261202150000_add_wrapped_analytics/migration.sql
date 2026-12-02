-- AlterTable
ALTER TABLE "customer_wrapped"
  ADD COLUMN "first_opened_at" TIMESTAMP(3),
  ADD COLUMN "last_opened_at" TIMESTAMP(3),
  ADD COLUMN "open_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "furthest_card" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "finished_at" TIMESTAMP(3),
  ADD COLUMN "shared_at" TIMESTAMP(3),
  ADD COLUMN "share_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "replay_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "brand_clicked_at" TIMESTAMP(3),
  ADD COLUMN "brand_click_count" INTEGER NOT NULL DEFAULT 0;
