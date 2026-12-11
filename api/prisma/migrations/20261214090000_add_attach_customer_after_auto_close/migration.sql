-- A reminder, and no supervisor needed, to add the customer for a few minutes after a POS or transfer closes an order (off by default).
ALTER TABLE "organizations" ADD COLUMN "attach_customer_after_auto_close" BOOLEAN NOT NULL DEFAULT false;
