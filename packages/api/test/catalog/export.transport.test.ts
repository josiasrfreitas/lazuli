import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter, createTRPCContext, downloadTableExport } from "@lazuli/api";
import { db } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";

void test("HTTP status, metadata and download lose pending access on SYSTEM_ADMIN demotion", async (context) => {
  const user = await db.user.create({
    data: { role: "SYSTEM_ADMIN", email: randomUUID() + "@example.org", name: "Exportação" },
  });
  context.after(async () => {
    await db.generatedArtifact.deleteMany({ where: { requestedById: user.id } });
    await db.user.delete({ where: { id: user.id } });
  });
  const session = { user: { email: user.email } };
  const endpoint = "/api/trpc";
  const spreadsheet = { key: "vagas_turmas", chart: null, title: "Turmas" };
  const { id } = await db.generatedArtifact.create({
    data: {
      kind: "CATALOG_XLSX",
      requestedById: user.id,
      expiresAt: new Date("2099-01-01"),
      exportRequest: spreadsheet,
    },
  });
  const call = (path: string, init?: RequestInit): Promise<Response> =>
    fetchRequestHandler({
      endpoint,
      router: appRouter,
      req: new Request("http://localhost" + endpoint + "/" + path, init),
      createContext: async () => ({
        ...(await createTRPCContext({ db, session })),
        dispatchSpreadsheet: () => Promise.resolve(),
      }),
    });
  const busy = await call("catalog.requestExport", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ json: spreadsheet }),
  });
  assert.equal(busy.status, 429);
  await db.generatedArtifact.update({
    where: { id },
    data: {
      completedAt: new Date(),
      fileName: "Turmas.xlsx",
      storageBucket: "private",
      storageObject: id,
      exportRequest: { ...spreadsheet, writtenCapabilities: [], systemOnly: true },
    },
  });
  const query = "?input=" + encodeURIComponent(JSON.stringify({ json: { id } }));
  const ready = await call("reports.tableExportStatus" + query);
  assert.equal(ready.status, 200);
  await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
  for (const path of ["reports.tableExportStatus", "reports.getArtifact"]) {
    const denied = await call(path + query);
    assert.equal(denied.status, 403);
  }
  const read = context.mock.method(getStorage(), "read", () =>
    Promise.resolve({ bytes: new Uint8Array(), contentType: "application/octet-stream" }),
  );
  const download = await downloadTableExport(await createTRPCContext({ db, session }), id);
  assert.equal(download.status, 403);
  assert.equal(read.mock.callCount(), 0);
});
