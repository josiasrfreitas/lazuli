import { Prisma, type DatabaseClient } from "@lazuli/db";
import { previewStudentContract } from "@lazuli/domain";
import { getStorage } from "@lazuli/storage";
import { contractPreviewSnapshotSchema } from "@lazuli/validators";
import { studentContractPdf } from "./pdf.js";

const contentType = "application/pdf";

export async function processContractPreviewPdf(
  db: DatabaseClient,
  id: string,
): Promise<{ status: string }> {
  const startedAt = new Date();
  const where = {
    id,
    kind: "CONTRACT_PREVIEW_PDF" as const,
    deletedAt: null,
    completedAt: null,
    failedAt: null,
  };
  const storage = getStorage();
  const key = "contract-previews/" + id + ".pdf";
  const artifact = await claimArtifact(db, { where, startedAt, bucket: storage.bucket, key });
  if (!artifact) return { status: "SKIPPED" };

  const authorized = {
    ...where,
    startedAt,
    requestedBy: { isEnabled: true, deletedAt: null, role: { in: ["ADMIN", "SYSTEM_ADMIN"] } },
    student: { deletedAt: null },
  } satisfies Prisma.GeneratedArtifactWhereInput;
  let uploaded = false;
  try {
    const active = await db.generatedArtifact.updateMany({
      where: authorized,
      data: { exportRequest: Prisma.DbNull },
    });
    if (!active.count) throw new Error("EXPORT_ACCESS_DENIED");
    const snapshot = contractPreviewSnapshotSchema.parse(artifact.exportRequest);
    const bytes = await studentContractPdf(previewStudentContract(snapshot), id);
    await storage.put({ key, contentType, bytes });
    uploaded = true;
    await completeArtifact(db, authorized);
    return { status: "COMPLETED" };
  } catch {
    await db.generatedArtifact.updateMany({
      where: { ...where, startedAt },
      data: { failedAt: new Date(), errorCode: "EXPORT_FAILED", exportRequest: Prisma.DbNull },
    });
    if (uploaded) await storage.remove({ bucket: storage.bucket, key });
    throw new Error("CONTRACT_PREVIEW_PDF_FAILED");
  }
}

// Persist the planned key before writing bytes. Expiry can then clean up even
// if the process exits after S3 accepted the upload but before completion.
async function claimArtifact(
  db: DatabaseClient,
  {
    where,
    startedAt,
    bucket,
    key,
  }: {
    where: Prisma.GeneratedArtifactWhereInput;
    startedAt: Date;
    bucket: string;
    key: string;
  },
): Promise<{ exportRequest: Prisma.JsonValue } | undefined> {
  const [artifact] = await db.generatedArtifact.updateManyAndReturn({
    where: { ...where, startedAt: null, expiresAt: { gt: startedAt } },
    data: { startedAt, storageBucket: bucket, storageObject: key },
    select: { exportRequest: true },
  });
  return artifact;
}

/** Completion fails when the request was revoked or expired while the file was uploading. */
async function completeArtifact(
  db: DatabaseClient,
  authorized: Prisma.GeneratedArtifactWhereInput,
): Promise<void> {
  const completedAt = new Date();
  const result = await db.generatedArtifact.updateMany({
    where: { ...authorized, expiresAt: { gt: completedAt } },
    data: { completedAt, contentType },
  });
  if (!result.count) throw new Error("EXPORT_CANCELLED");
}
