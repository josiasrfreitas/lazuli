import { createHash } from "node:crypto";
import type { GcsOptions } from "./gcs.js";
import type { StorageOptions } from "./storage.js";

const BUCKET_IDENTITY_LENGTH = 20;

/** Old worktrees also get an isolated bucket before their next workspace setup. */
function localBucket(environment: NodeJS.ProcessEnv): string {
  if (!environment.DATABASE_URL) {
    throw new Error("Configure S3_BUCKET or DATABASE_URL for isolated local storage.");
  }
  const database = new URL(environment.DATABASE_URL);
  const identity = `${database.host}${database.pathname}`;
  return `lazuli-local-${createHash("sha256").update(identity).digest("hex").slice(0, BUCKET_IDENTITY_LENGTH)}`;
}

function assertRemoteStorageConfiguration(options: {
  deploymentEnvironment: string | undefined;
  bucket: string;
  endpoint: string | undefined;
  local: boolean;
}): void {
  const { deploymentEnvironment, bucket, endpoint, local } = options;
  if (deploymentEnvironment !== "staging" && deploymentEnvironment !== "prod") return;
  if (local || !bucket.startsWith(`lazuli-${deploymentEnvironment}-`) || endpoint) {
    throw new Error(`Invalid S3 configuration for ${deploymentEnvironment}.`);
  }
}

function gcsConfig(environment: NodeJS.ProcessEnv): GcsOptions {
  const stage = environment.LAZULI_ENV;
  const bucket = environment.GCS_BUCKET ?? "";
  const legacyBuckets =
    environment.GCS_LEGACY_BUCKETS?.split(",")
      .map((name) => name.trim())
      .filter(Boolean) ?? [];
  const forbidden = [
    environment.S3_BUCKET,
    environment.S3_ENDPOINT,
    environment.STORAGE_EMULATOR_HOST,
    environment.GOOGLE_APPLICATION_CREDENTIALS,
  ];
  if (
    environment.NODE_ENV !== "production" ||
    (stage !== "staging" && stage !== "prod") ||
    forbidden.some(Boolean) ||
    [bucket, ...legacyBuckets].some(
      (name) => !name.startsWith(`lazuli-${stage}-`) || !/^[a-z0-9.-]+[a-z0-9]$/u.test(name),
    )
  )
    throw new Error("Invalid GCS configuration for remote storage.");
  return { provider: "gcs", bucket, legacyBuckets };
}

export function storageConfig(environment = process.env): StorageOptions | GcsOptions {
  if (environment.STORAGE_PROVIDER === "gcs") return gcsConfig(environment);
  if (
    (environment.STORAGE_PROVIDER && environment.STORAGE_PROVIDER !== "s3") ||
    environment.GCS_BUCKET ||
    environment.GCS_LEGACY_BUCKETS
  )
    throw new Error("Invalid storage provider configuration.");
  return s3Config(environment);
}

function s3Config(environment: NodeJS.ProcessEnv): StorageOptions {
  const local = environment.NODE_ENV !== "production";
  const bucket = environment.S3_BUCKET || (local ? localBucket(environment) : "");
  if (!bucket) throw new Error("S3_BUCKET is required in production.");
  const endpoint = environment.S3_ENDPOINT || (local ? "http://localhost:9090" : undefined);
  assertRemoteStorageConfiguration({
    deploymentEnvironment: environment.LAZULI_ENV,
    bucket,
    endpoint,
    local,
  });
  return {
    bucket,
    createLocalBucket: local,
    client: {
      region: environment.AWS_REGION || "us-east-1",
      ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
      // Production uses the SDK credential chain (including IAM task/instance roles).
      ...(local ? { credentials: { accessKeyId: "local", secretAccessKey: "local" } } : {}),
    },
  };
}
