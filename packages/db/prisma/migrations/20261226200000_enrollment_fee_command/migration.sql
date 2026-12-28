-- Requests already answered for the enrollment fee of a contract, so a late retry does not act again.
CREATE TABLE "EnrollmentFeeCommand" (
  "command_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "contract_id" UUID NOT NULL,
  "fingerprint" TEXT NOT NULL,
  CONSTRAINT "EnrollmentFeeCommand_pkey" PRIMARY KEY ("command_id")
);
CREATE INDEX "EnrollmentFeeCommand_contract_id_idx" ON "EnrollmentFeeCommand"("contract_id");
ALTER TABLE "EnrollmentFeeCommand" ADD CONSTRAINT "EnrollmentFeeCommand_contract_id_fkey"
  FOREIGN KEY ("contract_id") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
