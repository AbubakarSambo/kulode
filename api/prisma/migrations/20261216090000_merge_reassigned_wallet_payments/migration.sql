-- Reassigning a wallet payment to another customer used to add a second WALLET payment row to
-- the order instead of moving the first one, so payment totals (shift report, sales by payment
-- method) counted those orders twice. For each such order: point the new customer's wallet debit
-- at the original payment, keep the reassignment note on it, and delete the duplicate row.
--
-- The original is the payment the reversal (REFUND) wallet transaction points at; it was written
-- in the same database transaction as the duplicate. An order is only touched when that original
-- is a WALLET payment for the same amount on the same order, so anything unexpected is left alone.
-- Safe to run twice: a merged original no longer has a matching REFUND pointing elsewhere.
DO $$
DECLARE
  dup RECORD;
  original_id TEXT;
BEGIN
  FOR dup IN
    SELECT id, order_id, amount, notes, created_at
    FROM payments
    WHERE notes LIKE 'Payment reassigned from another customer:%'
    ORDER BY created_at
  LOOP
    SELECT w.payment_id INTO original_id
    FROM wallet_transactions w
    WHERE w.order_id = dup.order_id
      AND w.type = 'REFUND'
      AND w.payment_id IS NOT NULL
      AND w.payment_id <> dup.id
      AND abs(extract(epoch FROM w.created_at - dup.created_at)) < 5
    ORDER BY abs(extract(epoch FROM w.created_at - dup.created_at))
    LIMIT 1;

    IF original_id IS NULL THEN
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM payments p
      WHERE p.id = original_id AND p.order_id = dup.order_id AND p.payment_method = 'WALLET' AND p.amount = dup.amount
    ) THEN
      CONTINUE;
    END IF;

    UPDATE wallet_transactions SET payment_id = original_id WHERE payment_id = dup.id;
    UPDATE payments
      SET notes = CASE WHEN notes IS NULL OR notes = '' THEN dup.notes ELSE notes || E'\n' || dup.notes END
      WHERE id = original_id;
    DELETE FROM payments WHERE id = dup.id;
  END LOOP;
END $$;
