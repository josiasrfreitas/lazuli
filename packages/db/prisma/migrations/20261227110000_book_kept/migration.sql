-- A book whose debt was forgiven stays with the student; one whose sale was called off does not.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "Installment" ADD COLUMN "book_kept" BOOLEAN NOT NULL DEFAULT false;
-- Until now forgiving was the only thing that waived an installment of a book.
UPDATE "Installment" installment SET "book_kept" = true
FROM "Order" "order"
WHERE "order".id = installment.order_id AND "order".kind = 'MATERIAL'
  AND "order".cancelled_at IS NULL AND installment.waived_at IS NOT NULL;
