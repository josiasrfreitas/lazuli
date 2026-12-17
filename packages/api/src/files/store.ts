import { createHash, randomUUID } from "node:crypto";
import { getStorage } from "@lazuli/storage";
import { MAX_UPLOAD_FILE_BYTES, z } from "@lazuli/validators";
import type { DatabaseClient, TransactionClient } from "@lazuli/db";
import { badRequest } from "../trpc/errors.js";
import { proofUploadInput, proofBytes } from "./bytes.js";

export const RECOVERY_MS = 2_592_000_000;
const UPLOAD_MS = 3_600_000;
const MAX_NAME_LENGTH = 180;
const extensions = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpeg", "jpg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};
const metadata = z
  .object({
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(MAX_NAME_LENGTH)
      .regex(/^[^/\\\p{Cc}]+\.[a-zA-Z]+$/u),
    contentType: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
    byteLength: z.number().int().positive().max(MAX_UPLOAD_FILE_BYTES),
  })
  .strict();
export async function upload(
  db: DatabaseClient,
  { uploaderId, request }: { uploaderId: string; request: Request },
): Promise<{ id: string }> {
  const input = proofUploadInput(request, {
    schema: metadata,
    message: "Escolha PDF, JPEG, PNG ou WebP de até 50 MB.",
  });
  if (
    !extensions[input.contentType].includes(input.fileName.split(".").at(-1)?.toLowerCase() ?? "")
  )
    throw badRequest("Extensão inválida.");
  const bytes = await proofBytes(request, input);
  const storage = getStorage();
  const key = "uploads/" + randomUUID();
  const expiresAt = new Date(Date.now() + UPLOAD_MS);
  const { id } = await db.storedFile.create({
    data: {
      ...input,
      uploaderId,
      key,
      bucket: storage.bucket,
      expiresAt,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  });
  await storage.put({ key, bytes, contentType: input.contentType });
  const ready = await db.storedFile.updateMany({
    where: { id, state: "UPLOADING" },
    data: { state: "READY" },
  });
  if (!ready.count) {
    await storage.remove({ key, bucket: storage.bucket });
    throw badRequest("Envio expirado.");
  }
  return { id };
}

export async function claimFiles(
  db: TransactionClient,
  { ids, uploaderId, now }: { ids: string[]; uploaderId: string; now: Date },
): Promise<void> {
  const result = await db.storedFile.updateMany({
    where: { id: { in: ids }, uploaderId, state: "READY", expiresAt: { gt: now } },
    data: { state: "ATTACHED", expiresAt: null },
  });
  if (result.count !== ids.length) throw badRequest("Anexo indisponível.");
}
export async function trashFiles(
  db: TransactionClient,
  { ids, now }: { ids: string[]; now: Date },
): Promise<void> {
  await db.storedFile.updateMany({
    where: { id: { in: ids }, state: "ATTACHED" },
    data: { state: "TRASH", deletedAt: now, expiresAt: new Date(now.getTime() + RECOVERY_MS) },
  });
}
export async function restoreFiles(
  db: TransactionClient,
  { ids, now }: { ids: string[]; now: Date },
): Promise<void> {
  const result = await db.storedFile.updateMany({
    where: { id: { in: ids }, state: "TRASH", expiresAt: { gt: now } },
    data: { state: "ATTACHED", expiresAt: null, deletedAt: null },
  });
  if (result.count !== ids.length) throw badRequest("Anexo indisponível.");
}
