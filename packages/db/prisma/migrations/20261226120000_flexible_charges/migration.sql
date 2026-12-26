-- A charge posted on its own can be retried safely, like other finance commands.
ALTER TABLE "Order" ADD COLUMN "command_id" UUID, ADD COLUMN "command_fingerprint" TEXT;
CREATE UNIQUE INDEX "Order_command_id_key" ON "Order"("command_id");

-- Any kind of charge may belong to a contract. The contract still supplies the payer.
ALTER TABLE "Order" DROP CONSTRAINT "Order_party_source_check";
ALTER TABLE "Order" ADD CONSTRAINT "Order_party_source_check" CHECK (
  (contract_id IS NOT NULL AND payer_id IS NULL)
  OR (contract_id IS NULL AND payer_id IS NOT NULL)
);

-- Charges without a contract may fall due on any day of the month.
ALTER TABLE "Order" DROP CONSTRAINT "Order_due_day_check";
ALTER TABLE "Order" ADD CONSTRAINT "Order_due_day_check" CHECK (due_day BETWEEN 1 AND 31);
