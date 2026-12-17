ALTER TABLE "Contract"
  ADD COLUMN "signed_on" DATE,
  ADD COLUMN "signature_recorded_by_id" UUID REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "signature_version" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "contract_signature_complete" CHECK (("signed_on" IS NULL) = ("signature_recorded_by_id" IS NULL));
