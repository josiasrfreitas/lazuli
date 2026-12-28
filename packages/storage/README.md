# Storage

`@lazuli/storage` owns server-side file operations: `put`, `read`, and `remove`.
Web and worker use Google Cloud Storage on GCP. Adobe S3Mock stays local, and the S3 adapter
remains available during the transition.

Applications authorize access before calling storage. Keep filenames, owners and other metadata
in PostgreSQL; use opaque UUIDs in object keys. Persist the returned `{ bucket, key }` with the
attachment. When migrating between S3 buckets, configure `additionalBuckets` in `createStorage`
for reads/removals of historical references; uploads always use the configured primary bucket.
References outside the configured buckets are rejected before contacting either provider. The
package does not create public URLs or set public ACLs. Downloads go through an authenticated
application endpoint.

## Canonical integration

The provider-independent `Storage`, `StoredFile`, and `StoredFileReference` contracts live in
`src/contracts.ts`. Consumers import them from `@lazuli/storage`; the provider implementations and
configuration remain inside this package. Use `getStorage()` for the environment-configured
singleton or `createStorage(options)` for an explicitly configured S3 integration.

For each feature:

1. Authorize the actor and validate the actual bytes, allowed types and size before `put`.
2. Generate an opaque key on the server (for example `student-attachments/${randomUUID()}`).
   Never use a person's name, document number or the uploaded filename in the key.
3. Persist the returned reference with filename, MIME type, byte length, owner and uploader in
   PostgreSQL. If persistence fails, remove the uploaded object; arrange retry/reconciliation if
   cleanup fails. Object storage and PostgreSQL do not share a transaction.
4. For reads and removal, authorize against the database record and use its stored reference.
   A bucket allowlist is an environment boundary, not per-user authorization.
5. Process heavy work through the worker with identifiers only; keep bytes and personal data out
   of job payloads and logs.

`system/` holds fixed, versioned files of the app itself, with no person's data and no database record:
see `packages/api/src/assistant/names/SOURCES.md`.

Existing integrations: `packages/api/src/assessment-files/transport.ts` and
`packages/api/src/admissions/placement.ts`; worker reads use this same package.

## Google Cloud

Set `NODE_ENV=production`, `LAZULI_ENV=staging` or `prod`, `STORAGE_PROVIDER=gcs` and
`GCS_BUCKET=lazuli-<stage>-<name>` in both processes. The SDK uses Application Default
Credentials from the attached service account. Grant object create, get and delete on the
private environment bucket. Provision it with uniform bucket-level access and public access
prevention. Omit `S3_BUCKET`, `S3_ENDPOINT`, `STORAGE_EMULATOR_HOST` and
`GOOGLE_APPLICATION_CREDENTIALS`. The local bootstrap variable `GCS_ARTIFACTS_BUCKET` does
not select an application bucket.

Before cutover, check for duplicate keys across source buckets, copy objects to the primary
GCS bucket preserving keys and MIME types, then verify contents. Stop on key collisions.
List the old same-environment S3 bucket names in `GCS_LEGACY_BUCKETS` separated by commas.
They are aliases for reads and cleanup in the **same GCS bucket**. No S3 requests are made.
New uploads return the GCS bucket name. Keep aliases until all database references and
pending cleanup records have been migrated. Rolling back after writes requires reconciling
objects, deletions and database references first.

## Local development and transitional S3

Use `STORAGE_PROVIDER=s3` (the default) and leave `GCS_BUCKET` and `GCS_LEGACY_BUCKETS` empty.

From the repository root, run `docker compose up -d s3`. Data persists in `s3-data`.
The HTTP endpoint is `http://localhost:9090`; no AWS account or credentials are needed.
The first upload creates the workspace bucket automatically. Workspace setup writes `S3_BUCKET`;
older worktrees fall back to a stable bucket derived from the isolated database identity.
Run `docker compose up -d s3` once from a checkout containing this service; it is shared per machine.

| Variable        | Development                                      | Production                                |
| --------------- | ------------------------------------------------ | ----------------------------------------- |
| `S3_BUCKET`     | Workspace bucket, or derived from `DATABASE_URL` | Required, pre-provisioned private bucket  |
| `S3_ENDPOINT`   | Defaults to `http://localhost:9090`              | Omit for AWS S3                           |
| `AWS_REGION`    | Defaults to `us-east-1`                          | Region containing the bucket              |
| AWS credentials | Fixed dummy credentials                          | SDK credential chain, preferably IAM role |

Production requires `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject` on the application prefix.
Bucket provisioning, public-access blocking, encryption and retention belong to infrastructure;
the application never creates a production bucket. Configure `NODE_ENV=production` for AWS.

`createStorage` also accepts explicit configuration for server integrations. Do not expose raw
bucket/key inputs to unauthenticated callers. File type and size rules belong to the feature.

References: [AWS SDK v3 S3 examples](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html),
[S3Mock configuration](https://github.com/adobe/S3Mock/tree/5.2.3).
