-- CreateTable
CREATE TABLE "SupplierPaymentReversal" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "paymentId" UUID NOT NULL,
    "occurredOn" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdById" UUID NOT NULL,

    CONSTRAINT "SupplierPaymentReversal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPaymentReversal_paymentId_key" ON "SupplierPaymentReversal"("paymentId");

-- CreateIndex
CREATE INDEX "SupplierPaymentReversal_createdById_idx" ON "SupplierPaymentReversal"("createdById");

-- AddForeignKey
ALTER TABLE "SupplierPaymentReversal" ADD CONSTRAINT "SupplierPaymentReversal_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SupplierPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentReversal" ADD CONSTRAINT "SupplierPaymentReversal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
