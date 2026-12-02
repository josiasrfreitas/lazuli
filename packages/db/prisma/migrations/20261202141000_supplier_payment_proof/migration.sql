-- CreateTable
CREATE TABLE "SupplierPaymentProof" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    "paymentId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "byteLength" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "key" TEXT NOT NULL,

    CONSTRAINT "SupplierPaymentProof_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPaymentProof_paymentId_key" ON "SupplierPaymentProof"("paymentId");

-- CreateIndex
CREATE INDEX "SupplierPaymentProof_uploadedById_idx" ON "SupplierPaymentProof"("uploadedById");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPaymentProof_bucket_key_key" ON "SupplierPaymentProof"("bucket", "key");

-- AddForeignKey
ALTER TABLE "SupplierPaymentProof" ADD CONSTRAINT "SupplierPaymentProof_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SupplierPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentProof" ADD CONSTRAINT "SupplierPaymentProof_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPaymentProof"
    ADD CONSTRAINT "SupplierPaymentProof_byteLength_check" CHECK ("byteLength" BETWEEN 1 AND 5242880),
    ADD CONSTRAINT "SupplierPaymentProof_contentType_check" CHECK ("contentType" IN ('application/pdf', 'image/jpeg', 'image/png'));
