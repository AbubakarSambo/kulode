-- One-off: dollar-priced passes sold on 28 Dec 2026 (Lagos) before their dollar price was entered were
-- saved with no dollar amount. Give those lines the price entered that evening. Naira figures are 0 on
-- these lines and are not touched. Matches nothing outside the database these ids belong to.
UPDATE "order_items" AS i
SET "usd_unit_price" = p.usd_price
FROM (VALUES
  ('08a77962-78c0-453a-8cf8-7e59f75e8c44', 10.00),
  ('6642376a-7163-4791-afcc-b4e8c891b941', 9.00),
  ('c928d4b9-5309-4878-975f-84be6c8d2dfb', 18.00),
  ('ed74178a-54c5-4a18-85f3-478e00313f5b', 14.00),
  ('c26d5a81-7eee-4873-bbc6-812735887502', 17.50)
) AS p(menu_item_id, usd_price), "orders" AS o
WHERE i."menu_item_id" = p.menu_item_id
  AND o."id" = i."order_id"
  AND o."status" = 'CLOSED_PAID'
  -- closed_at is UTC; this is 28 Dec in Lagos (UTC+1).
  AND o."closed_at" >= '2026-12-27 23:00:00' AND o."closed_at" < '2026-12-28 23:00:00'
  AND i."usd_unit_price" IS NULL
  AND i."unit_price" = 0 AND i."amount" = 0;
