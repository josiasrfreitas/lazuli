import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import {
  createCaller,
  downloadContractPreviewDocx,
  downloadContractPreviewPdf,
  downloadTableExport,
} from "@lazuli/api";
import { db } from "@lazuli/db";
import { ADMIN_FIXTURE } from "../support/support.js";

void after(() => db.$disconnect());

for (const { kind, extension, status, download, wrongStatus, wrongDownload } of [
  {
    kind: "CONTRACT_PREVIEW_PDF",
    extension: ".pdf",
    status: "contractPreviewPdfStatus",
    download: downloadContractPreviewPdf,
    wrongStatus: "contractPreviewDocxStatus",
    wrongDownload: downloadContractPreviewDocx,
  },
  {
    kind: "CONTRACT_PREVIEW_DOCX",
    extension: ".docx",
    status: "contractPreviewDocxStatus",
    download: downloadContractPreviewDocx,
    wrongStatus: "contractPreviewPdfStatus",
    wrongDownload: downloadContractPreviewPdf,
  },
] as const) {
  void it(`isolates ${kind} by format, owner, expiration and student`, async () => {
    const id = randomUUID();
    const studentId = randomUUID();
    const owner = { ...ADMIN_FIXTURE, id: randomUUID(), email: id + "@example.org" };
    const now = new Date("2026-12-12T12:00:00Z");
    const expiresAt = new Date("2026-12-12T12:30:00Z");
    const ctx = { db, staffUser: owner, now };
    const other = { ...ctx, staffUser: ADMIN_FIXTURE };
    const expired = { ...ctx, now: expiresAt };
    try {
      await db.user.create({ data: owner });
      await db.student.create({
        data: { id: studentId, fullName: "Teste de prévia", status: "ACTIVE" },
      });
      await db.generatedArtifact.create({
        data: {
          id,
          studentId,
          kind,
          requestedById: owner.id,
          expiresAt,
          completedAt: now,
          storageBucket: "test",
          storageObject: id + extension,
          fileName: "Previa" + extension,
        },
      });
      const caller = createCaller(ctx);
      assert.equal(await caller.finance[status]({ id }), "ready");
      await assert.rejects(caller.finance[wrongStatus]({ id }), { code: "NOT_FOUND" });
      const otherFormat = await wrongDownload(ctx, id);
      assert.equal(otherFormat.status, 404);
      await assert.rejects(caller.reports.getArtifact({ id }), { code: "NOT_FOUND" });
      await assert.rejects(caller.reports.tableExportStatus({ id }), { code: "NOT_FOUND" });
      const tableDownload = await downloadTableExport(ctx, id);
      assert.equal(tableDownload.status, 404);
      for (const denied of [other, expired]) {
        await assert.rejects(createCaller(denied).finance[status]({ id }), {
          code: "NOT_FOUND",
        });
        const deniedDownload = await download(denied, id);
        assert.equal(deniedDownload.status, 404);
      }
      await db.student.update({ where: { id: studentId }, data: { deletedAt: now } });
      await assert.rejects(caller.finance[status]({ id }), { code: "NOT_FOUND" });
      const deletedStudentDownload = await download(ctx, id);
      assert.equal(deletedStudentDownload.status, 404);
    } finally {
      await db.generatedArtifact.deleteMany({ where: { id } });
      await db.student.deleteMany({ where: { id: studentId } });
      await db.user.deleteMany({ where: { id: owner.id } });
    }
  });
}
