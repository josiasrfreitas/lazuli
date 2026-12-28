-- A short name typed with the charge, such as "Segunda via do certificado". Older charges have none.
ALTER TABLE "Order" ADD COLUMN "description" TEXT;
ALTER TABLE "Order" ADD CONSTRAINT "Order_description_check" CHECK (
  description IS NULL OR char_length(btrim(description)) BETWEEN 1 AND 120
);
