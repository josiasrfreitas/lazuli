import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { createCaller, createTRPCContext, downloadTableExport } from "@lazuli/api";
import { db, type DatabaseClient } from "@lazuli/db";
import { getStorage, type StoredFileReference } from "@lazuli/storage";
import { processTableExport } from "../../src/exports/process.js";

const catalog = { key: "receita_mensal", title: "Receita", chart: null };
const table = { source: { listing: "Alunos" as const, filters: {} }, criteria: [] };
type Kind = "TABLE_XLSX" | "CATALOG_XLSX";
const minute = 60000;

async function setup(context: TestContext): Promise<{
  actor: string;
  session: () => ReturnType<typeof createTRPCContext>;
  request: (kind: Kind) => Promise<{ id: string }>;
  removed: StoredFileReference[];
  uploaded: StoredFileReference[];
  duringUpload: { run: () => Promise<void> };
}> {
  const user = await db.user.create({
    data: { email: randomUUID() + "@example.org", role: "ADMIN", name: "Planilha" },
  });
  const actor = user.id;
  context.after(async () => {
    await db.generatedArtifact.deleteMany({ where: { requestedById: actor } });
    await db.user.update({ where: { id: actor }, data: { deletedAt: null } });
    await db.user.delete({ where: { id: actor } });
  });
  const session = (): ReturnType<typeof createTRPCContext> =>
    createTRPCContext({ db, session: { user: { email: user.email } } });
  const caller = createCaller({
    ...(await session()),
    dispatchSpreadsheet: () => Promise.resolve(),
  });
  const storage = getStorage();
  const uploaded: StoredFileReference[] = [];
  const removed: StoredFileReference[] = [];
  const duringUpload = { run: (): Promise<void> => Promise.resolve() };
  context.mock.method(storage, "put", async ({ key }: { key: string }) => {
    const ref = { bucket: storage.bucket, key };
    uploaded.push(ref);
    await duringUpload.run();
    return ref;
  });
  context.mock.method(storage, "remove", (ref: StoredFileReference) => {
    removed.push(ref);
    return Promise.resolve();
  });
  return {
    actor,
    session,
    removed,
    uploaded,
    duringUpload,
    request: (kind) =>
      kind === "TABLE_XLSX"
        ? caller.reports.requestTableExport(table)
        : caller.catalog.requestExport(catalog),
  };
}

void test("one simultaneous request across spreadsheet kinds per person", async (context) => {
  const { request } = await setup(context);
  const attempts = await Promise.allSettled([request("TABLE_XLSX"), request("CATALOG_XLSX")]);
  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  const rejected = attempts.find((attempt) => attempt.status === "rejected");
  assert.ok(rejected);
  assert.match(String(rejected.reason), /planilha/iu);
});

function publicationFault(committed: boolean): DatabaseClient {
  return db.$extends({
    query: {
      generatedArtifact: {
        async updateMany({ args, query }) {
          if (!args.data.completedAt) return query(args);
          if (committed) await query(args);
          throw new Error("publication disconnected");
        },
      },
    },
  }) as never as DatabaseClient;
}

for (const kind of ["TABLE_XLSX", "CATALOG_XLSX"] as const) {
  void test(kind + " removes a file when storage loses the upload response", async (context) => {
    const { request, uploaded, removed, duringUpload, session } = await setup(context);
    const { id } = await request(kind);
    duringUpload.run = () => Promise.reject(new Error("disconnected"));
    const result = processTableExport(db, id);
    if (kind === "TABLE_XLSX") await assert.rejects(result, /TABLE_EXPORT_FAILED/u);
    else assert.deepEqual(await result, { status: "FAILED" });
    assert.equal(uploaded.length, 1);
    assert.deepEqual(removed, uploaded);
    const caller = createCaller(await session());
    if (kind === "CATALOG_XLSX") {
      await assert.rejects(caller.reports.getArtifact({ id }), { code: "FORBIDDEN" });
      return;
    }
    const metadata = await caller.reports.getArtifact({ id });
    assert.equal(metadata.storageObject, null);
  });

  void test(
    kind + " stores its key before upload and cleans up a failed publication",
    async (context) => {
      const { request, uploaded, removed, duringUpload } = await setup(context);
      const { id } = await request(kind);
      let persisted: string | null = null;
      duringUpload.run = async () => {
        const row = await db.generatedArtifact.findUniqueOrThrow({ where: { id } });
        persisted = row.storageObject;
      };
      const result = processTableExport(publicationFault(false), id);
      if (kind === "TABLE_XLSX") await assert.rejects(result, /TABLE_EXPORT_FAILED/u);
      else assert.deepEqual(await result, { status: "FAILED" });
      assert.equal(uploaded.length, 1);
      assert.deepEqual(removed, uploaded);
      assert.equal(persisted, uploaded[0]?.key);
      const row = await db.generatedArtifact.findUniqueOrThrow({ where: { id } });
      assert.ok(row.failedAt);
    },
  );

  void test(
    kind + " preserves a committed file when the publication acknowledgement is lost",
    async (context) => {
      const { request, removed } = await setup(context);
      const { id } = await request(kind);
      assert.deepEqual(await processTableExport(publicationFault(true), id), {
        status: "COMPLETED",
      });
      assert.deepEqual(removed, []);
    },
  );

  void test(
    kind + " recovers interrupted uploads without stealing live attempts",
    async (context) => {
      const { request, removed } = await setup(context);
      const { id } = await request(kind);
      const ref = { bucket: getStorage().bucket, key: "table-exports/" + id + "/test.xlsx" };
      await db.generatedArtifact.update({
        where: { id },
        data: { startedAt: new Date(), storageBucket: ref.bucket, storageObject: ref.key },
      });
      assert.deepEqual(await processTableExport(db, id), { status: "SKIPPED" });
      assert.deepEqual(removed, []);
      await assert.rejects(request(kind), { code: "TOO_MANY_REQUESTS" });
      await db.generatedArtifact.update({
        where: { id },
        data: { startedAt: new Date(Date.now() - 30 * minute) },
      });
      await processTableExport(db, id);
      assert.deepEqual(removed, [ref]);
      const row = await db.generatedArtifact.findUniqueOrThrow({ where: { id } });
      assert.ok(row.failedAt);
      await request(kind);
    },
  );

  void test(
    kind + " rejects demotion during upload and removes the unpublished file",
    async (context) => {
      const { request, actor, duringUpload, uploaded, removed } = await setup(context);
      const { id } = await request(kind);
      duringUpload.run = async () => {
        await db.user.update({ where: { id: actor }, data: { role: "SECRETARY" } });
      };
      assert.deepEqual(await processTableExport(db, id), { status: "SKIPPED" });
      assert.equal(uploaded.length, 1);
      assert.deepEqual(removed, uploaded);
    },
  );

  void test(
    kind + " getArtifact stops reporting ready at the exact expiry time",
    async (context) => {
      const { request, session } = await setup(context);
      const { id } = await request(kind);
      assert.deepEqual(await processTableExport(db, id), { status: "COMPLETED" });
      const ctx = await session();
      const file = await createCaller(ctx).reports.getArtifact({ id });
      assert.ok(file.expiresAt);
      const before = createCaller({ ...ctx, now: new Date(file.expiresAt.getTime() - 1) });
      const available = await before.reports.getArtifact({ id });
      assert.equal(available.status, "ready");
      const expired = { ...ctx, now: file.expiresAt };
      const { reports } = createCaller(expired);
      await assert.rejects(reports.getArtifact({ id }), { code: "NOT_FOUND" });
      await assert.rejects(reports.tableExportStatus({ id }), { code: "NOT_FOUND" });
      const response = await downloadTableExport(expired, id);
      assert.equal(response.status, 404);
    },
  );

  void test(kind + " status and download follow session demotion and expiry", async (context) => {
    const { request, actor, session } = await setup(context);
    const { id } = await request(kind);
    assert.deepEqual(await processTableExport(db, id), { status: "COMPLETED" });
    await db.user.update({ where: { id: actor }, data: { role: "SECRETARY" } });
    const demoted = await session();
    const response = await downloadTableExport(demoted, id);
    assert.equal(response.status, 403);
    // SECRETARY signs in, so the demoted requester keeps a session and is refused by capability.
    assert.equal(demoted.staffUser?.role, "SECRETARY");
    await assert.rejects(createCaller(demoted).reports.tableExportStatus({ id }), {
      code: "FORBIDDEN",
    });
    const current = await db.user.update({ where: { id: actor }, data: { role: "ADMIN" } });
    const restricted = createCaller({ db, staffUser: { ...current, role: "SECRETARY" } });
    await assert.rejects(restricted.reports.tableExportStatus({ id }), { code: "FORBIDDEN" });
    await db.generatedArtifact.update({ where: { id }, data: { expiresAt: new Date(0) } });
    await assert.rejects(createCaller(await session()).reports.tableExportStatus({ id }), {
      code: "NOT_FOUND",
    });
  });
}
for (const change of ["disabled", "deleted"] as const) {
  void test("catalog refuses " + change + " requester before upload", async (context) => {
    const { request, actor, uploaded } = await setup(context);
    const { id } = await request("CATALOG_XLSX");
    await db.user.update({
      where: { id: actor },
      data: change === "deleted" ? { deletedAt: new Date() } : { isEnabled: false },
    });
    assert.deepEqual(await processTableExport(db, id), { status: "FAILED" });
    assert.deepEqual(uploaded, []);
  });
}
