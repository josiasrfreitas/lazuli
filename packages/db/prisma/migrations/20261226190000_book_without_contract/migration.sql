-- A book given on a full scholarship charges nothing, with or without a contract.
ALTER TABLE "Order" DROP CONSTRAINT "Order_principal_amount_cents_positive_check";
ALTER TABLE "Order" ADD CONSTRAINT "Order_principal_amount_cents_positive_check" CHECK (
  "principal_amount_cents" > 0 OR
  ("principal_amount_cents" = 0 AND "installment_count" IS NOT NULL AND "installment_count" = 0
    AND ("kind" = 'MATERIAL' OR ("kind" = 'TUITION' AND "contract_id" IS NOT NULL)))
);
