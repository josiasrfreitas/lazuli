import assert from "node:assert/strict";
import { test } from "node:test";
import { createCaller, downloadTableExport, type Context } from "@lazuli/api";
import type { DatabaseClient, Prisma } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import { processTableExport } from "../../src/exports/process.js";

const id = "4fbca9ba-4f16-4c8c-9257-a08070685682";

for (const role of ["ADMIN", "SECRETARY"] as const) {
  void test(`Alunos generated as ${role} requires the classes written at generation`, async (t) => {
    const storage = getStorage();
    const artifact = {
      id,
      kind: "TABLE_XLSX",
      failedAt: null,
      requestedAt: new Date(),
      requestedById: "requester",
      fileName: "Alunos.xlsx",
      exportRequest: { source: { listing: "Alunos", filters: {} }, criteria: [] },
    };
    const empty = () => Promise.resolve([]);
    const tx = {
      user: { findFirst: () => Promise.resolve({ role }) },
      period: { findMany: empty },
      student: { findMany: empty, groupBy: empty },
    };
    const client = {
      ...tx,
      generatedArtifact: {
        findFirst: () => Promise.resolve(artifact),
        updateMany: ({ data }: Prisma.GeneratedArtifactUpdateManyArgs) => {
          Object.assign(artifact, data);
          return Promise.resolve({ count: 1 });
        },
      },
    };
    const db = {
      ...client,
      $transaction: (run: (transaction: typeof client) => Promise<unknown>) => run(client),
    } as never as DatabaseClient;
    t.mock.method(storage, "put", () => Promise.resolve({ bucket: storage.bucket, key: id }));
    const read = t.mock.method(storage, "read", () =>
      Promise.resolve({ bytes: new Uint8Array(), contentType: "application/octet-stream" }),
    );
    assert.deepEqual(await processTableExport(db, id), { status: "COMPLETED" });
    const context = (current: typeof role): Context => ({
      db,
      staffUser: {
        id: artifact.requestedById,
        role: current,
        name: "Test",
        email: "test@example.org",
        isEnabled: true,
        roles: [current],
      },
    });
    const download = (current: typeof role) => downloadTableExport(context(current), id);
    assert.equal((await download(role)).status, 200);
    assert.equal((await createCaller(context(role)).reports.getArtifact({ id })).id, id);
    if (role === "ADMIN") {
      assert.equal((await download("SECRETARY")).status, 403);
      await assert.rejects(createCaller(context("SECRETARY")).reports.getArtifact({ id }), {
        code: "FORBIDDEN",
      });
    }
    assert.equal(read.mock.callCount(), 1);
  });
}
