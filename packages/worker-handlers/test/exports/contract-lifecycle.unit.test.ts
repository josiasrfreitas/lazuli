import assert from "node:assert/strict";
import { test } from "node:test";
import { type DatabaseClient, Prisma } from "@lazuli/db";
import { getStorage, type StoredFileReference } from "@lazuli/storage";
import { studentContractExamples } from "../../../domain/test/support/student-contract-examples.js";
import {
  processContractPreviewDocx,
  processContractPreviewPdf,
  removeExpiredExports,
} from "../../src/exports/process.js";

const id = "4fbca9ba-4f16-4c8c-9257-a08070685682";

for (const { kind, extension, processPreview, contentType: expectedType, signature } of [
  {
    kind: "CONTRACT_PREVIEW_PDF",
    extension: "pdf",
    processPreview: processContractPreviewPdf,
    contentType: "application/pdf",
    signature: "%PDF-",
  },
  {
    kind: "CONTRACT_PREVIEW_DOCX",
    extension: "docx",
    processPreview: processContractPreviewDocx,
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    signature: "PK",
  },
]) {
  void test(`a revoked ${extension} cannot complete or publish, and redelivery cannot reuse its snapshot`, async (context) => {
    const storage = getStorage();
    const file = { bucket: storage.bucket, key: "contract-previews/" + id + "." + extension };
    const removed: StoredFileReference[] = [];
    const writes: Prisma.GeneratedArtifactUpdateManyArgs[] = [];
    let uploaded = 0;
    context.mock.method(
      storage,
      "put",
      ({ key, contentType, bytes }: Parameters<typeof storage.put>[0]) => {
        assert.equal(key, file.key);
        assert.equal(contentType, expectedType);
        assert.equal(Buffer.from(bytes.subarray(0, signature.length)).toString(), signature);
        assert.equal(writes[0]?.data.exportRequest, Prisma.DbNull);
        uploaded++;
        return Promise.resolve(file);
      },
    );
    context.mock.method(storage, "remove", (ref: StoredFileReference) => {
      removed.push(ref);
      return Promise.resolve();
    });
    const db = {
      generatedArtifact: {
        // Only the delegate methods used by the job are needed.
        updateManyAndReturn: ({ where, data }: Prisma.GeneratedArtifactUpdateManyAndReturnArgs) => {
          assert.equal(where?.startedAt, null);
          assert.equal(where?.kind, kind);
          assert.equal(data.storageObject, file.key);
          return Promise.resolve(uploaded ? [] : [{ exportRequest: studentContractExamples.EX1 }]);
        },
        updateMany: (input: Prisma.GeneratedArtifactUpdateManyArgs) => {
          writes.push(input);
          // Authorization is revoked while uploading the bytes.
          return Promise.resolve({ count: input.data.completedAt ? 0 : 1 });
        },
      },
    } as never as DatabaseClient;
    await assert.rejects(processPreview(db, id), { message: kind + "_FAILED" });
    assert.equal(writes[1]?.data.contentType, expectedType);
    assert.deepEqual(writes[1]?.where?.student, { deletedAt: null });
    assert.deepEqual(writes[1]?.where?.requestedBy, {
      isEnabled: true,
      deletedAt: null,
      // Only a requester still holding contracts-receivables may receive the preview.
      role: { in: ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"] },
    });
    assert.equal(writes.at(-1)?.data.errorCode, "EXPORT_FAILED");
    assert.equal(writes.at(-1)?.data.exportRequest, Prisma.DbNull);
    assert.deepEqual(removed, [file]);
    assert.deepEqual(await processPreview(db, id), { status: "SKIPPED" });
    assert.equal(uploaded, 1);
  });
}

void test("recovery deletes expired requests with and without files, retaining unexpired exports", async (context) => {
  const removed: StoredFileReference[] = [];
  const deleted: string[] = [];
  context.mock.method(getStorage(), "remove", (ref: StoredFileReference) => {
    removed.push(ref);
    return Promise.resolve();
  });
  const start = Date.now();
  const db = {
    generatedArtifact: {
      updateManyAndReturn: () => Promise.resolve([]),
      // Only the delegate methods used by the job are needed.
      findMany: ({ where }: Prisma.GeneratedArtifactFindManyArgs) => {
        assert.deepEqual(where?.kind, {
          in: ["TABLE_XLSX", "CATALOG_XLSX", "CONTRACT_PREVIEW_PDF", "CONTRACT_PREVIEW_DOCX"],
        });
        const expiresAt = where?.expiresAt;
        assert.ok(
          expiresAt &&
            typeof expiresAt === "object" &&
            "lte" in expiresAt &&
            expiresAt.lte instanceof Date,
        );
        assert.ok(expiresAt.lte.getTime() >= start && expiresAt.lte.getTime() <= Date.now());
        return Promise.resolve(
          deleted.length > 0
            ? []
            : [
                { id: "expired-without-file", storageBucket: null, storageObject: null },
                { id: "expired-with-file", storageBucket: "private", storageObject: "example.pdf" },
              ],
        );
      },
      delete: ({ where }: Prisma.GeneratedArtifactDeleteArgs) => {
        deleted.push(String(where.id));
        return Promise.resolve({});
      },
    },
  } as never as DatabaseClient;
  await removeExpiredExports(db);
  assert.deepEqual(removed, [{ bucket: "private", key: "example.pdf" }]);
  assert.deepEqual(deleted, ["expired-without-file", "expired-with-file"]);
});
