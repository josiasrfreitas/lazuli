import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

export function configuration(env, args) {
  const stage = env.LAZULI_ENV;
  const target = env.GCS_BUCKET;
  const sources = env.GCS_LEGACY_BUCKETS?.split(",").map((name) => name.trim()) ?? [];
  const mode = args[0] ?? "--dry-run";
  if (
    args.length > 1 ||
    !["--dry-run", "--verify", "--copy"].includes(mode) ||
    !["staging", "prod"].includes(stage) ||
    env.AWS_REGION !== "us-east-2" ||
    env.STORAGE_EMULATOR_HOST ||
    env.S3_ENDPOINT ||
    env.AWS_ENDPOINT_URL ||
    env.AWS_ENDPOINT_URL_S3 ||
    env.GOOGLE_CLOUD_UNIVERSE_DOMAIN ||
    !sources.length ||
    new Set(sources).size !== sources.length ||
    [target, ...sources].some(
      (name) => !name?.startsWith(`lazuli-${stage}-`) || !/^[a-z0-9.-]+[a-z0-9]$/u.test(name),
    )
  )
    throw new Error("Invalid migration configuration");
  return { mode, sources, target, region: env.AWS_REGION };
}

async function digest(stream, output) {
  const hash = createHash("sha256");
  let bytes = 0;
  const meter = new Transform({
    transform(chunk, encoding, done) {
      bytes += chunk.length;
      hash.update(chunk);
      done(null, chunk);
    },
  });
  const sink =
    output ??
    new Writable({
      write(chunk, encoding, done) {
        done();
      },
    });
  await pipeline(stream, meter, sink);
  return { bytes, hash: hash.digest("hex") };
}

async function matches(destination, item, metadata, original) {
  const stored = await destination.read(item.key);
  const result = await digest(stored.stream);
  return (
    original.bytes === item.size &&
    isDeepStrictEqual(original, result) &&
    isDeepStrictEqual(metadata, stored.metadata)
  );
}

// Cap in-flight streams and wait for an entire batch before stopping on conflicts.
async function batches(items, compare, counts) {
  const maxStreams = 12;
  for (let i = 0; i < items.length; i += maxStreams) {
    const results = await Promise.allSettled(items.slice(i, i + maxStreams).map(compare));
    if (results.some((result) => result.status === "rejected"))
      throw new Error("Object transfer failed");
    if (counts.mismatches) return;
  }
}

export async function migrate({ source, destination }, mode = "--dry-run") {
  const counts = {
    mode,
    objects: 0,
    bytes: 0,
    duplicates: 0,
    extra: 0,
    missing: 0,
    mismatches: 0,
    copied: 0,
    verified: 0,
  };
  await destination.requirePrivate();
  const inventory = new Map();
  for await (const item of source.list()) {
    if (!item.key || !item.etag || !Number.isSafeInteger(item.size) || item.size < 0)
      throw new Error("Incomplete S3 inventory");
    if (inventory.has(item.key)) counts.duplicates++;
    inventory.set(item.key, item);
    counts.objects++;
    counts.bytes += item.size;
  }
  const existing = new Set();
  for await (const key of destination.list()) {
    if (!inventory.has(key)) counts.extra++;
    existing.add(key);
  }
  if (counts.duplicates || counts.extra) return { ...counts, ok: false };

  // Compare every existing object before permitting any writes.
  const pending = [];
  const present = [];
  for (const item of inventory.values()) {
    if (existing.has(item.key)) present.push(item);
    else pending.push(item);
  }
  await batches(
    present,
    async (item) => {
      const { stream, metadata } = await source.read(item);
      if (await matches(destination, item, metadata, await digest(stream))) counts.verified++;
      else counts.mismatches++;
    },
    counts,
  );
  counts.missing = pending.length;
  if (counts.mismatches || (mode === "--verify" && pending.length)) return { ...counts, ok: false };

  await batches(
    pending,
    async (item) => {
      const { stream, metadata } = await source.read(item);
      const output = mode === "--copy" ? destination.create(item.key, metadata) : undefined;
      const original = await digest(stream, output);
      if (
        original.bytes !== item.size ||
        (output && !(await matches(destination, item, metadata, original)))
      ) {
        counts.mismatches++;
        return;
      }
      if (output) {
        counts.copied++;
        counts.verified++;
        counts.missing--;
      }
    },
    counts,
  );
  return { ...counts, ok: counts.mismatches === 0 };
}
