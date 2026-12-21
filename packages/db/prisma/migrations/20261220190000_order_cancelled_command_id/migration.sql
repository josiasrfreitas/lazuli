-- AlterTable
ALTER TABLE "Order" ADD COLUMN "cancelled_command_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Order_cancelled_command_id_key" ON "Order"("cancelled_command_id");
