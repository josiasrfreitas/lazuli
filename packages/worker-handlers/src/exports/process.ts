import { renderCatalog, type RenderInput, type Rendered } from "./catalog.js";
import { ChartWorkbookError } from "./chart-workbook.js";
import {
  type Capability,
  administrativeRolesHolding,
  TABLE_EXPORT_CAPABILITIES,
  tableExportAccess,
} from "@lazuli/api/artifact-access";
import type { DatabaseClient } from "@lazuli/db";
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

export async function processTableExport(
  db: DatabaseClient,
  id: string,
): Promise<{ status: string }> {
  const where = {
    id,
    kind: { in: ["TABLE_XLSX" as const, "CATALOG_XLSX" as const] },
    deletedAt: null,
    expiresAt: { gt: new Date() },
    completedAt: null,
    failedAt: null,
  };
  const artifact = await db.generatedArtifact.findFirst({ where });
  if (!artifact) return { status: "SKIPPED" };
  const startedAt = new Date();
  const claim = await db.generatedArtifact.updateMany({
    where: { ...where, startedAt: null },
    data: { startedAt },
  });
  if (!claim.count) return { status: "SKIPPED" };
  try {
    const actor = artifact.requestedById;
    if (!actor) throw new Error("EXPORT_ACCESS_DENIED");
    const render = artifact.kind === "CATALOG_XLSX" ? renderCatalog : renderTable;
    const { bytes, request, writtenCapabilities, systemOnly } = await render(db, {
      actor,
      raw: artifact.exportRequest,
      now: artifact.requestedAt,
    });
    const file = await getStorage().put({
      key: "table-exports/" + id + "/" + startedAt.getTime() + ".xlsx",
      contentType: TYPE,
      bytes,
    });
    const committed = await db.generatedArtifact.updateMany({
      where: {
        ...where,
        startedAt,
        requestedBy: {
          isEnabled: true,
          deletedAt: null,
          role: systemOnly
            ? "SYSTEM_ADMIN"
            : { in: administrativeRolesHolding(writtenCapabilities) },
        },
      },
      data: {
        exportRequest: { ...request, writtenCapabilities },
        storageBucket: file.bucket,
        storageObject: file.key,
        contentType: TYPE,
        completedAt: new Date(),
      },
    });
    if (!committed.count) {
      await getStorage().remove(file);
      await db.generatedArtifact.updateMany({
        where: { ...where, startedAt },
        data: { failedAt: new Date(), errorCode: "EXPORT_ACCESS_DENIED" },
      });
    }
    return { status: committed.count ? "COMPLETED" : "SKIPPED" };
  } catch (error) {
    await db.generatedArtifact.updateMany({
      where: { ...where, startedAt },
      data: {
        failedAt: new Date(),
        errorCode: "EXPORT_FAILED",
        ...(error instanceof ChartWorkbookError ? { errorMessage: error.message } : {}),
      },
    });
    return failedExport(artifact.kind);
  }
}

/** The existing daily file recovery job also disposes of expired private exports. */
export async function removeExpiredExports(db: DatabaseClient): Promise<void> {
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
