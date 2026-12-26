import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { Readable, Writable } from "node:stream";
import { it } from "node:test";

import { adapters } from "./cloud.mjs";
import { configuration, migrate } from "./migrate.mjs";

const { S3Client } = createRequire(
  new URL("../../../packages/storage/package.json", import.meta.url),
)("@aws-sdk/client-s3");
const env = {
  LAZULI_ENV: "staging",
  AWS_REGION: "us-east-2",
  GCS_LEGACY_BUCKETS: "lazuli-staging-old",
  GCS_BUCKET: "lazuli-staging-private",
};
const key = "private/opaque";
const bytes = Buffer.from([0, 255, 42]);
const metadata = {
  contentType: "application/pdf",
  contentDisposition: "attachment",
  cacheControl: "private, no-store",
  metadata: { origin: "original" },
};

function fixture({ duplicate, insecure, corrupt, race } = {}) {
  const stored = new Map();
  const writes = [];
  const s3 = new S3Client({ region: env.AWS_REGION });
  s3.send = async (command) => {
    const { Bucket, Key, IfMatch } = command.input;
    assert.equal(Bucket, env.GCS_LEGACY_BUCKETS);
    if (command.constructor.name === "ListObjectsV2Command") {
      const item = { Key: key, Size: bytes.length, ETag: "opaque" };
      return { Contents: duplicate ? [item, item] : [item] };
    }
    assert.equal(command.constructor.name, "GetObjectCommand");
    assert.equal(Key, key);
    assert.equal(IfMatch, "opaque");
    return {
      Body: Readable.from([bytes]),
      ContentLength: bytes.length,
      ContentType: metadata.contentType,
      ContentDisposition: metadata.contentDisposition,
      Metadata: metadata.metadata,
    };
  };
  const gcs = {
    bucket(name) {
      assert.equal(name, env.GCS_BUCKET);
      return {
        getMetadata: async () => [
          {
            iamConfiguration: {
              publicAccessPrevention: insecure ? "inherited" : "enforced",
              uniformBucketLevelAccess: { enabled: true },
            },
          },
        ],
        getFilesStream: () => Array.from(stored.keys(), (name) => ({ name })),
        file(name, options) {
          assert.equal(name, key);
          return {
            getMetadata: async () => [{ ...stored.get(key).metadata, generation: "1" }],
            createReadStream({ decompress }) {
              assert.equal(decompress, false);
              assert.equal(options.generation, "1");
              return Readable.from([stored.get(key).bytes]);
            },
            createWriteStream({ preconditionOpts, validation, metadata: fields }) {
              assert.equal(preconditionOpts.ifGenerationMatch, 0);
              assert.equal(validation, false);
              assert.deepEqual(fields, metadata);
              writes.push(name);
              return new Writable({
                write(chunk, encoding, done) {
                  if (race) return done(new Error("precondition failed"));
                  stored.set(name, {
                    bytes: corrupt ? Buffer.alloc(bytes.length) : chunk,
                    metadata: fields,
                  });
                  done();
                },
              });
            },
          };
        },
      };
    },
  };
  return { services: adapters(configuration(env, []), { s3, gcs }), stored, writes };
}

void it("rejects ambiguous modes and cross-environment migrations without logging input", () => {
  assert.equal(configuration(env, []).mode, "--dry-run");
  for (const args of [["--copy", "--verify"], ["--apply"]]) {
    assert.throws(() => configuration(env, args), /Invalid migration/u);
  }
  assert.throws(() => configuration({ ...env, GCS_BUCKET: "lazuli-prod-private" }, []));
  const result = spawnSync(process.execPath, ["infra/migration/storage/run.mjs", "--copy"], {
    env: { ...env, GCS_LEGACY_BUCKETS: key },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migração interrompida/u);
  assert.ok(!(result.stderr + result.stdout).includes(key));
});

void it("simulates by default, copies once and verifies the full inventory", async () => {
  const { services, stored, writes } = fixture();
  const plan = await migrate(services);
  assert.equal(plan.ok, true);
  assert.equal(plan.missing, 1);
  assert.ok(!JSON.stringify(plan).includes(key));
  assert.equal((await migrate(services, "--verify")).ok, false);
  assert.equal(writes.length, 0);
  const copy = await migrate(services, "--copy");
  assert.equal(copy.ok, true);
  assert.equal(copy.copied, 1);
  assert.deepEqual(stored.get(key), { bytes, metadata });
  assert.equal((await migrate(services, "--copy")).copied, 0);
  assert.equal((await migrate(services, "--verify")).verified, 1);
  assert.equal(writes.length, 1);
});

void it("blocks duplicates, unexpected destination files and unsafe buckets before writes", async () => {
  const first = fixture({ duplicate: true });
  assert.equal((await migrate(first.services, "--copy")).duplicates, 1);
  const second = fixture();
  second.stored.set("extra", {});
  assert.equal((await migrate(second.services, "--copy")).extra, 1);
  const third = fixture({ insecure: true });
  await assert.rejects(migrate(third.services, "--copy"), /privacy/u);
  assert.deepEqual([...first.writes, ...second.writes, ...third.writes], []);
});

void it("detects same-size corruption and metadata conflicts without replacing the object", async () => {
  const { services, writes, stored } = fixture({ corrupt: true });
  assert.equal((await migrate(services, "--copy")).ok, false);
  assert.equal((await migrate(services, "--verify")).mismatches, 1);
  stored.set(key, { bytes, metadata: { ...metadata, contentType: "image/jpeg" } });
  assert.equal((await migrate(services, "--copy")).mismatches, 1);
  assert.equal(writes.length, 1);
});

void it("stops if another process creates the object after inventory", async () => {
  const { services, stored } = fixture({ race: true });
  await assert.rejects(migrate(services, "--copy"), /Object transfer failed/u);
  assert.equal(stored.size, 0);
});
