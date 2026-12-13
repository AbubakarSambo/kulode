ALTER TABLE "users" ADD COLUMN "last_login_at" TIMESTAMP(3), ADD COLUMN "last_seen_at" TIMESTAMP(3);
ALTER TABLE "user_organizations" ADD COLUMN "last_seen_at" TIMESTAMP(3);
