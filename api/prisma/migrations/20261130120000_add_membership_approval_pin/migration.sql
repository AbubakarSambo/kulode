-- Per-organisation approval PIN for members from another organisation
ALTER TABLE "user_organizations" ADD COLUMN "pin_hash" TEXT;
ALTER TABLE "user_organizations" ADD COLUMN "pin_set_at" TIMESTAMP(3);
