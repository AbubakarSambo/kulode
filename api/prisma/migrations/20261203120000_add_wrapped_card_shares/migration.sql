-- Which cards a diner shared as a picture: { "<card key>": count }. Counts only.
ALTER TABLE "customer_wrapped" ADD COLUMN "card_shares" JSONB NOT NULL DEFAULT '{}';
