-- Waiters keep to their own tables (off by default).
ALTER TABLE "organizations" ADD COLUMN "waiters_own_tables_only" BOOLEAN NOT NULL DEFAULT false;
