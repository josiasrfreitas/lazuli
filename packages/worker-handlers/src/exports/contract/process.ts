import { ARTIFACT_CAPABILITIES, administrativeRolesHolding } from "@lazuli/api/artifact-access";
import { Prisma, type DatabaseClient } from "@lazuli/db";
import { previewStudentContract } from "@lazuli/domain";
import { getStorage } from "@lazuli/storage";
import { contractPreviewSnapshotSchema } from "@lazuli/validators";
import { studentContractDocx } from "./docx.js";
import { studentContractPdf } from "./pdf.js";

const formats = {
  pdf: { kind: "CONTRACT_PREVIEW_PDF", contentType: "application/pdf", render: studentContractPdf },
  docx: {
    kind: "CONTRACT_PREVIEW_DOCX",
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    render: studentContractDocx,
  },
} as const;

export function processContractPreviewPdf(
  db: DatabaseClient,
  id: string,
): Promise<{ status: string }> {
  return processContractPreview(db, { id, format: "pdf" });
}

export function processContractPreviewDocx(
  db: DatabaseClient,
  id: string,
): Promise<{ status: string }> {
  return processContractPreview(db, { id, format: "docx" });
}

async function processContractPreview(
  db: DatabaseClient,
  { id, format }: { id: string; format: keyof typeof formats },
): Promise<{ status: string }> {
  const { kind, contentType, render } = formats[format];
  const startedAt = new Date();
  const where = {
    id,
    kind,
    deletedAt: null,
    completedAt: null,
    failedAt: null,
  };
  const storage = getStorage();
  const key = "contract-previews/" + id + "." + format;
  const artifact = await claimArtifact(db, { where, startedAt, bucket: storage.bucket, key });
  if (!artifact) return { status: "SKIPPED" };

  const authorized = {
    ...where,
    startedAt,
    requestedBy: {
      isEnabled: true,
      deletedAt: null,
      role: { in: administrativeRolesHolding(ARTIFACT_CAPABILITIES[kind]) },
    },
    student: { deletedAt: null },
  } satisfies Prisma.GeneratedArtifactWhereInput;
  let uploaded = false;
  try {
    await authorizeRender(db, authorized);
    const snapshot = contractPreviewSnapshotSchema.parse(artifact.exportRequest);
    const bytes = await render(previewStudentContract(snapshot), id);
    await storage.put({ key, contentType, bytes });
    uploaded = true;
    await completeArtifact(db, { authorized, contentType });
    return { status: "COMPLETED" };
  } catch {
    await db.generatedArtifact.updateMany({
      where: { ...where, startedAt },
      data: { failedAt: new Date(), errorCode: "EXPORT_FAILED", exportRequest: Prisma.DbNull },
    });
    if (uploaded) await storage.remove({ bucket: storage.bucket, key });
    throw new Error(kind + "_FAILED");
  }
}

async function authorizeRender(
  db: DatabaseClient,
  where: Prisma.GeneratedArtifactWhereInput,
): Promise<void> {
  const active = await db.generatedArtifact.updateMany({
    where,
    data: { exportRequest: Prisma.DbNull },
  });
  if (!active.count) throw new Error("EXPORT_ACCESS_DENIED");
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
  {
    authorized,
    contentType,
  }: { authorized: Prisma.GeneratedArtifactWhereInput; contentType: string },
): Promise<void> {
  const completedAt = new Date();
  const result = await db.generatedArtifact.updateMany({
    where: { ...authorized, expiresAt: { gt: completedAt } },
    data: { completedAt, contentType },
  });
  if (!result.count) throw new Error("EXPORT_CANCELLED");
}
