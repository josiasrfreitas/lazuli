import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { getStorage, type StoredFileReference } from "@lazuli/storage";
import type { proofFileSchema, z } from "@lazuli/validators";
import type { FinanceDatabase } from "./shared.js";

type Proof = { fileName: string; contentType: string; sha256: string };

function sameReference(saved: StoredFileReference | null, uploaded: StoredFileReference): boolean {
  return saved?.bucket === uploaded.bucket && saved.key === uploaded.key;
}

function confirmSameFile(existing: Proof, file: Proof): void {
  if (
    existing.sha256 !== file.sha256 ||
    existing.fileName !== file.fileName ||
    existing.contentType !== file.contentType
  )
    throw new TRPCError({ code: "CONFLICT", message: "Este pagamento já tem outro comprovante." });
}

export type SupplierProofUpload = {
  paymentId: string;
  metadata: z.infer<typeof proofFileSchema>;
  bytes: Buffer;
};

export async function attachSupplierProof(
  db: FinanceDatabase,
  { uploadedById, paymentId, metadata, bytes }: SupplierProofUpload & { uploadedById: string },
): Promise<void> {
  const payment = await db.supplierPayment.findUnique({
    where: { id: paymentId },
    select: { id: true },
  });
  if (!payment) throw new TRPCError({ code: "NOT_FOUND", message: "Pagamento não encontrado." });
  const file = { ...metadata, sha256: createHash("sha256").update(bytes).digest("hex") };
  const where = { paymentId };
  const existing = await db.supplierPaymentProof.findUnique({ where });
  if (existing) return confirmSameFile(existing, file);

  const storage = getStorage();
  // Retrying the same upload after an interrupted response reuses its object.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([file.fileName, file.contentType, file.sha256]))
    .digest("hex");
  const reference = await storage.put({
    key: `supplier-payment-proofs/${paymentId}/${fingerprint}`,
    bytes,
    contentType: file.contentType,
  });
  let winner: Proof & StoredFileReference;
  try {
    const inserted = await db.supplierPaymentProof.createMany({
      data: { paymentId, uploadedById, ...file, ...reference },
      skipDuplicates: true,
    });
    if (inserted.count) return;
    // A concurrent upload won the unique payment constraint.
    winner = await db.supplierPaymentProof.findUniqueOrThrow({ where });
  } catch (error) {
    // A lost database response can mean the insert actually committed.
    const saved = await db.supplierPaymentProof.findUnique({
      where,
      select: { bucket: true, key: true },
    });
    // Without a winner, another attempt may still be about to link this same object.
    if (saved && !sameReference(saved, reference)) await storage.remove(reference);
    throw error;
  }
  if (!sameReference(winner, reference)) await storage.remove(reference);
  confirmSameFile(winner, file);
}
