import assert from "node:assert/strict";
import { test } from "node:test";
import { createCaller, downloadTableExport, type Context } from "@lazuli/api";
import type { DatabaseClient, Prisma } from "@lazuli/db";
import { getStorage } from "@lazuli/storage";
import { processTableExport } from "../../src/exports/process.js";

const id = "4fbca9ba-4f16-4c8c-9257-a08070685682";

const empty = (): Promise<never[]> => Promise.resolve([]);

for (const role of ["ADMIN", "SECRETARY"] as const) {
  void test(`Alunos generated as ${role} requires the classes written at generation`, async (testContext) => {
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
      $transaction: <Result>(run: (transaction: typeof client) => Promise<Result>) => run(client),
    } as never as DatabaseClient;
    testContext.mock.method(storage, "put", () =>
      Promise.resolve({ bucket: storage.bucket, key: id }),
    );
    const read = testContext.mock.method(storage, "read", () =>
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
    const download = (current: typeof role): Promise<Response> =>
      downloadTableExport(context(current), id);
    const own = await download(role);
    assert.equal(own.status, 200);
    const metadata = await createCaller(context(role)).reports.getArtifact({ id });
    assert.equal(metadata.id, id);
    if (role === "ADMIN") {
      const afterDemotion = await download("SECRETARY");
      assert.equal(afterDemotion.status, 403);
      await assert.rejects(createCaller(context("SECRETARY")).reports.getArtifact({ id }), {
        code: "FORBIDDEN",
      });
    }
    assert.equal(read.mock.callCount(), 1);
  });
}
