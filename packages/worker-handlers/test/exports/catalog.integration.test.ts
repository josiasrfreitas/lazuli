import assert from "node:assert/strict";
import { test } from "node:test";
import { createCaller, downloadTableExport, type Context } from "@lazuli/api";
import { db } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import { strFromU8, unzipSync } from "fflate";
import { processTableExport } from "../../src/exports/process.js";

const request = {
  key: "receita_mensal",
  title: "Receita",
  input: { period: { from: "2025-01", to: "2025-01" } },
  chart: { category: "mes", series: [{ kind: "bar" as const, column: "previsto" }] },
};
const roles = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const;

void test("catalog generation and private reads enforce current roles", async (testContext) => {
  const user = await db.user.create({
    data: { name: "Export", email: "catalog-export@example.org", role: "ADMIN" },
  });
  testContext.after(async () => {
    await db.generatedArtifact.deleteMany({ where: { requestedById: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });
  let bytes: Uint8Array = new Uint8Array();
  const storage = getStorage();
  const put = testContext.mock.method(
    storage,
    "put",
    (file: { bytes: Uint8Array; key: string }) => {
      bytes = file.bytes;
      return Promise.resolve({ bucket: storage.bucket, key: file.key });
    },
  );
  testContext.mock.method(storage, "read", () =>
    Promise.resolve({ bytes, contentType: "application/octet-stream" }),
  );
  const context = (role: (typeof roles)[number]): Context => ({ db, staffUser: { ...user, role } });
  const dispatched: string[] = [];
  const admin = createCaller({
    ...context("ADMIN"),
    dispatchSpreadsheet: (id) => {
      dispatched.push(id);
      return Promise.resolve();
    },
  });
  const result = await admin.catalog.run({ key: request.key, input: request.input });
  assert.equal(result.status, "ok");
  for (const role of roles) {
    const { id } = await admin.catalog.requestExport(request);
    assert.equal(dispatched.at(-1), id);
    await db.user.update({ where: { id: user.id }, data: { role } });
    if (role !== "ADMIN" && role !== "SYSTEM_ADMIN") {
      const previous = put.mock.callCount();
      assert.deepEqual(await processTableExport(db, id), { status: "FAILED" });
      assert.equal(put.mock.callCount(), previous);
      assert.equal(await admin.reports.tableExportStatus({ id }), "failed");
      continue;
    }
    assert.deepEqual(await processTableExport(db, id), { status: "COMPLETED" });
    assert.equal(await admin.reports.tableExportStatus({ id }), "ready");
    const files = unzipSync(bytes);
    assert.match(strFromU8(files["xl/workbook.xml"]!), /Gráfico.*Dados/su);
    const sheet = strFromU8(files["xl/worksheets/sheet2.xml"]!);
    assert.match(strFromU8(files["xl/sharedStrings.xml"]!), /2025-01/u);
    const values = [...sheet.matchAll(/<c r="[BCD]2"[^>]*>\s*<v>([^<]+)<\/v>/gu)].map((match) =>
      Number(match[1]),
    );
    const row: Record<string, string | number | null> = result.rows[0]!;
    assert.deepEqual(values, [row.previsto, row.recebido, row.em_aberto]);
    for (const current of roles) {
      const ctx = context(current);
      const allowed = current === "SYSTEM_ADMIN" || current === "ADMIN";
      const response = await downloadTableExport(ctx, id);
      assert.equal(response.status, allowed ? 200 : 403);
      const metadata = createCaller(ctx).reports.getArtifact({ id });
      if (allowed) {
        const artifact = await metadata;
        assert.equal(artifact.kind, "CATALOG_XLSX");
      } else await assert.rejects(metadata, { code: "FORBIDDEN" });
    }
    for (const client of ["chat", "cli"] as const) {
      const ctx = { ...context(role), client };
      const response = await downloadTableExport(ctx, id);
      assert.equal(response.status, 403);
      await assert.rejects(createCaller(ctx).reports.getArtifact({ id }), { code: "FORBIDDEN" });
    }
    const other = { db, staffUser: { ...user, id: "4fbca9ba-4f16-4c8c-9257-a08070685682" } };
    const otherResponse = await downloadTableExport(other, id);
    assert.equal(otherResponse.status, 404);
    await assert.rejects(createCaller(other).reports.getArtifact({ id }), { code: "NOT_FOUND" });
  }
});
