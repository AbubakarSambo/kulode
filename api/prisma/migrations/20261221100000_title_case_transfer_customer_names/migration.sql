-- Customers added from transfers took the bank's all-capitals name.
UPDATE "customers" SET "name" = initcap("name") WHERE "auto_added_at" IS NOT NULL AND "name" = upper("name");
