import { SPREADSHEET_TIMEOUT_MS } from "@lazuli/job-contracts";
import { renderCatalog, type RenderInput, type Rendered } from "./catalog.js";
import { ChartWorkbookError } from "./chart-workbook.js";
import {
  type Capability,
  administrativeRolesHolding,
  TABLE_EXPORT_CAPABILITIES,
  tableExportAccess,
} from "@lazuli/api/artifact-access";
import type { DatabaseClient, Prisma } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import { tableExportSchema, type TableExportRequest } from "@lazuli/validators";
import { readExport } from "./listings.js";
import { buildWorkbook, type ExportTable } from "./workbook.js";

const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function readAuthorizedExport(
  db: DatabaseClient,
  { request, actor, now }: { request: TableExportRequest; actor: string; now: Date },
): Promise<{ data: ExportTable; writtenCapabilities: Capability[] }> {
  return db.$transaction(
    async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: actor, isEnabled: true, deletedAt: null },
        select: { role: true },
      });
      // The requester's profile may have changed since the request, so the rule runs again.
      const access = user ? tableExportAccess(user.role, request.source) : null;
      if (!access?.allowed) throw new Error("EXPORT_ACCESS_DENIED");
      const data = await readExport(tx, {
        source: request.source,
        actor,
        now,
        finance: access.finance,
      });
      const writtenCapabilities = [...TABLE_EXPORT_CAPABILITIES[request.source.listing]];
      if (request.source.listing === "Alunos" && access.finance)
        writtenCapabilities.push("contracts-receivables");
      return { data, writtenCapabilities };
    },
    { isolationLevel: "RepeatableRead", timeout: 180_000 },
  );
}

async function renderTable(
  db: DatabaseClient,
  { actor, raw, now }: RenderInput,
): Promise<Rendered> {
  const request = tableExportSchema.parse(raw);
  const { data, writtenCapabilities } = await readAuthorizedExport(db, { request, actor, now });
  return {
    bytes: await buildWorkbook(request, data),
    request,
    writtenCapabilities,
    systemOnly: false,
  };
}

// Keep worker failures free of row data, including nested exception causes.
function failedExport(kind: string): { status: string } {
  if (kind === "TABLE_XLSX") throw new Error("TABLE_EXPORT_FAILED");
  return { status: "FAILED" };
}

type Attempt = { id: string; startedAt: Date; storageObject: string; storageBucket: string };
type Outcome = { status: string };

async function publish(
  db: DatabaseClient,
  { attempt, rendered, actor }: { attempt: Attempt; rendered: Rendered; actor: string },
): Promise<boolean> {
  const { writtenCapabilities, systemOnly, request } = rendered;
  const committed = await db.generatedArtifact.updateMany({
    where: {
      ...attempt,
      requestedById: actor,
      completedAt: null,
      failedAt: null,
      deletedAt: null,
      expiresAt: { gt: new Date() },
      requestedBy: {
        isEnabled: true,
        deletedAt: null,
        role: systemOnly ? "SYSTEM_ADMIN" : { in: administrativeRolesHolding(writtenCapabilities) },
      },
    },
    data: {
      exportRequest: { ...request, writtenCapabilities },
      contentType: TYPE,
      completedAt: new Date(),
    },
  });
  return committed.count === 1;
}

// Claim failure atomically against publication. A disconnected commit may have
// succeeded. Never delete based on the exception alone, or on a stale read.
async function reconcile(
  db: DatabaseClient,
  {
    attempt,
    errorCode,
    errorMessage,
    uploadStarted,
  }: {
    attempt: Attempt;
    errorCode: string;
    errorMessage: string | null;
    uploadStarted: boolean;
  },
): Promise<boolean> {
  const failed = await db.generatedArtifact.updateMany({
    where: { ...attempt, completedAt: null, failedAt: null },
    data: { failedAt: new Date(), errorCode, errorMessage },
  });
  if (!failed.count) {
    const current = await db.generatedArtifact.findFirst({
      where: attempt,
      select: { completedAt: true, failedAt: true },
    });
    if (current?.completedAt) return true;
    if (!current?.failedAt) return false;
  }
  if (uploadStarted)
    await getStorage().remove({ bucket: attempt.storageBucket, key: attempt.storageObject });
  return false;
}

async function recoverInterrupted(db: DatabaseClient, id?: string): Promise<void> {
  const cutoff = new Date(Date.now() - SPREADSHEET_TIMEOUT_MS);
  const rows = await db.generatedArtifact.updateManyAndReturn({
    where: {
      ...(id ? { id } : {}),
      kind: { in: ["TABLE_XLSX", "CATALOG_XLSX"] },
      startedAt: { lte: cutoff },
      completedAt: null,
      failedAt: null,
      deletedAt: null,
    },
    data: { failedAt: new Date(), errorCode: "EXPORT_INTERRUPTED" },
    select: { storageBucket: true, storageObject: true },
  });
  for (const row of rows) {
    if (row.storageBucket && row.storageObject)
      await getStorage().remove({ bucket: row.storageBucket, key: row.storageObject });
  }
}

type Claim = {
  attempt: Attempt;
  artifact: {
    requestedById: string | null;
    kind: string;
    exportRequest: Prisma.JsonValue;
    requestedAt: Date;
  };
};

async function claimSpreadsheet(db: DatabaseClient, id: string): Promise<Claim | null> {
  const where = {
    id,
    kind: { in: ["TABLE_XLSX" as const, "CATALOG_XLSX" as const] },
    deletedAt: null,
    expiresAt: { gt: new Date() },
    completedAt: null,
    failedAt: null,
  };
  const artifact = await db.generatedArtifact.findFirst({ where });
  if (!artifact) return null;
  if (artifact.startedAt) {
    await recoverInterrupted(db, id);
    return null;
  }
  const storage = getStorage();
  const startedAt = new Date();
  const key = "table-exports/" + id + "/" + startedAt.getTime() + ".xlsx";
  const reservation = { startedAt, storageObject: key, storageBucket: storage.bucket };
  const claim = await db.generatedArtifact.updateMany({
    where: { ...where, startedAt: null },
    data: reservation,
  });
  return claim.count ? { attempt: { id, ...reservation }, artifact } : null;
}

export async function processTableExport(db: DatabaseClient, id: string): Promise<Outcome> {
  const claim = await claimSpreadsheet(db, id);
  if (!claim) return { status: "SKIPPED" };
  const { attempt, artifact } = claim;
  let uploadStarted = false;
  try {
    const actor = artifact.requestedById;
    if (!actor) throw new Error("EXPORT_ACCESS_DENIED");
    const render = artifact.kind === "CATALOG_XLSX" ? renderCatalog : renderTable;
    const rendered = await render(db, {
      actor,
      raw: artifact.exportRequest,
      now: artifact.requestedAt,
    });
    uploadStarted = true;
    await getStorage().put({
      key: attempt.storageObject,
      contentType: TYPE,
      bytes: rendered.bytes,
    });
    if (await publish(db, { attempt, rendered, actor })) return { status: "COMPLETED" };
  } catch (error) {
    const committed = await reconcile(db, {
      attempt,
      errorCode: "EXPORT_FAILED",
      errorMessage: error instanceof ChartWorkbookError ? error.message : null,
      uploadStarted,
    });
    return committed ? { status: "COMPLETED" } : failedExport(artifact.kind);
  }
  const committed = await reconcile(db, {
    attempt,
    errorCode: "EXPORT_ACCESS_DENIED",
    errorMessage: null,
    uploadStarted,
  });
  return { status: committed ? "COMPLETED" : "SKIPPED" };
}

/** The existing daily file recovery job also disposes of expired private exports. */
export async function removeExpiredExports(db: DatabaseClient): Promise<void> {
  await recoverInterrupted(db);
  const cutoff = new Date();
  for (;;) {
    const rows = await db.generatedArtifact.findMany({
      where: {
        kind: {
          in: ["TABLE_XLSX", "CATALOG_XLSX", "CONTRACT_PREVIEW_PDF", "CONTRACT_PREVIEW_DOCX"],
        },
        deletedAt: null,
        expiresAt: { lte: cutoff },
      },
      select: { id: true, storageBucket: true, storageObject: true },
      take: 50,
      orderBy: { id: "asc" },
    });
    if (rows.length === 0) return;
    for (const row of rows) {
      if (row.storageBucket && row.storageObject) {
        await getStorage().remove({ bucket: row.storageBucket, key: row.storageObject });
      }
      await db.generatedArtifact.delete({ where: { id: row.id } });
    }
  }
}
export { processContractPreviewPdf, processContractPreviewDocx } from "./contract/process.js";
