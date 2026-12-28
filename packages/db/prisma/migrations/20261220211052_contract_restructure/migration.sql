-- CreateTable
CREATE TABLE "ContractRestructure" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "command_id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "contract_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_name" TEXT NOT NULL,
    "effective_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "ContractRestructure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractRestructure_command_id_key" ON "ContractRestructure"("command_id");

-- CreateIndex
CREATE INDEX "ContractRestructure_contract_id_created_at_idx" ON "ContractRestructure"("contract_id", "created_at");

-- AddForeignKey
ALTER TABLE "ContractRestructure" ADD CONSTRAINT "ContractRestructure_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A tuition order can lose its last open installment and accept new lines later.
ALTER TABLE "Order" DROP CONSTRAINT "Order_principal_amount_cents_positive_check";
ALTER TABLE "Order" ADD CONSTRAINT "Order_principal_amount_cents_positive_check" CHECK (
  "principal_amount_cents" > 0 OR
  ("principal_amount_cents" = 0 AND "kind" IN ('MATERIAL', 'TUITION')
    AND "installment_count" IS NOT NULL AND "installment_count" = 0 AND "contract_id" IS NOT NULL)
);
