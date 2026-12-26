import assert from "node:assert/strict";
import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";
import { it } from "node:test";
import { Storage, CRC32C } from "@google-cloud/storage";

import { isolateStorageEndpoint } from "./env.js";
import { storageConfig } from "../src/config.js";
import { createGcsStorage } from "../src/gcs.js";

void it("routes legacy reads and cleanup to the private GCS bucket through the SDK", async (context) => {
  const bucket = "lazuli-staging-private";
  const legacy = "lazuli-staging-s3";
  const environment = {
    NODE_ENV: "production",
    LAZULI_ENV: "staging",
    STORAGE_PROVIDER: "gcs",
    GCS_BUCKET: bucket,
    GCS_LEGACY_BUCKETS: legacy,
  };
  assert.throws(
    () => storageConfig({ ...environment, GCS_LEGACY_BUCKETS: "lazuli-prod-private" }),
    /Invalid GCS/u,
  );
  assert.throws(
    () => storageConfig({ ...environment, STORAGE_EMULATOR_HOST: "http://localhost" }),
    /Invalid GCS/u,
  );
  assert.throws(
    () => storageConfig({ ...environment, STORAGE_PROVIDER: "s3" }),
    /Invalid storage provider/u,
  );
  const options = storageConfig(environment);
  assert.ok("provider" in options);
  const requests: string[] = [];
  const file = {
    key: "private/opaque",
    bytes: Uint8Array.of(0, 255, 42),
    contentType: "application/pdf",
  };
  const checksum = new CRC32C();
  checksum.update(Buffer.from(file.bytes));
  let upload: Buffer = Buffer.alloc(0);
  let removed = false;
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://localhost");
    requests.push(`${request.method} ${decodeURIComponent(url.pathname)}`);
    if (request.method === "POST") {
      void buffer(request)
        .then((body) => {
          upload = body;
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ name: file.key, bucket, crc32c: checksum.toString() }));
        })
        .catch(() => response.destroy());
    } else if (removed) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { code: 404, message: "Missing" } }));
    } else if (request.method === "DELETE") {
      removed = true;
      response.writeHead(204).end();
    } else {
      response.writeHead(200, { "content-type": file.contentType });
      response.end(file.bytes);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  isolateStorageEndpoint(context);
  const storage = createGcsStorage(
    options,
    new Storage({
      apiEndpoint: `http://127.0.0.1:${address.port}`,
      projectId: "test",
      apiKey: "test",
      retryOptions: { autoRetry: false },
    }),
  );
  const old = { bucket: legacy, key: file.key };
  const foreign = { ...old, bucket: "lazuli-prod-private" };
  await assert.rejects(storage.read(foreign), /outside configured buckets/u);
  await assert.rejects(storage.remove(foreign), /outside configured buckets/u);
  await assert.rejects(storage.put({ ...file, key: "" }), /bucket and object key/u);
  assert.equal(requests.length, 0);
  assert.deepEqual(await storage.put(file), { bucket, key: file.key });
  assert.ok(upload.includes(Buffer.from(file.bytes)));
  assert.ok(upload.includes(file.contentType));
  assert.ok(upload.includes("private, no-store"));
  assert.ok(!upload.includes("publicRead"));
  assert.deepEqual(await storage.read(old), { bytes: file.bytes, contentType: file.contentType });
  await storage.remove(old);
  await storage.remove(old);
  await assert.rejects(storage.read(old), { code: 404 });
  assert.deepEqual(requests, [
    `POST /upload/storage/v1/b/${bucket}/o`,
    `GET /storage/v1/b/${bucket}/o/${file.key}`,
    `DELETE /storage/v1/b/${bucket}/o/${file.key}`,
    `DELETE /storage/v1/b/${bucket}/o/${file.key}`,
    `GET /storage/v1/b/${bucket}/o/${file.key}`,
  ]);
});
