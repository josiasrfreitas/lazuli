import { createRequire } from "node:module";

// Reuse the exact SDK versions pinned for the application.
const storageRequire = createRequire(
  new URL("../../../packages/storage/package.json", import.meta.url),
);
const { S3Client, GetObjectCommand, paginateListObjectsV2 } = storageRequire("@aws-sdk/client-s3");
const { Storage } = storageRequire("@google-cloud/storage");

function metadata(fields) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined && value !== null),
  );
}

export function adapters(
  { region, sources, target },
  { s3 = new S3Client({ region, ignoreConfiguredEndpointUrls: true }), gcs = new Storage() } = {},
) {
  const bucket = gcs.bucket(target);
  const source = {
    async *list() {
      for (const name of sources) {
        for await (const page of paginateListObjectsV2({ client: s3 }, { Bucket: name })) {
          for (const object of page.Contents ?? []) {
            yield { bucket: name, key: object.Key, size: object.Size, etag: object.ETag };
          }
        }
      }
    },
    async read(item) {
      const file = await s3.send(
        new GetObjectCommand({
          Bucket: item.bucket,
          Key: item.key,
          IfMatch: item.etag,
        }),
      );
      if (
        !file.Body ||
        file.ContentLength !== item.size ||
        file.MissingMeta ||
        file.Expires ||
        file.ExpiresString ||
        file.ObjectLockMode ||
        file.ObjectLockLegalHoldStatus ||
        file.WebsiteRedirectLocation ||
        file.TagCount
      ) {
        file.Body?.destroy();
        throw new Error("Unexpected S3 object or unsupported metadata");
      }
      return {
        stream: file.Body,
        metadata: metadata({
          contentType: file.ContentType ?? "application/octet-stream",
          contentDisposition: file.ContentDisposition,
          contentEncoding: file.ContentEncoding,
          contentLanguage: file.ContentLanguage,
          cacheControl: file.CacheControl ?? "private, no-store",
          metadata: { ...file.Metadata },
        }),
      };
    },
  };
  const destination = {
    async requirePrivate() {
      const [info] = await bucket.getMetadata();
      if (
        info.iamConfiguration?.publicAccessPrevention !== "enforced" ||
        !info.iamConfiguration?.uniformBucketLevelAccess?.enabled
      )
        throw new Error("Destination privacy requirements failed");
    },
    async *list() {
      for await (const file of bucket.getFilesStream()) yield file.name;
    },
    async read(key) {
      const [info] = await bucket.file(key).getMetadata();
      if (!info.generation) throw new Error("Missing GCS generation");
      return {
        stream: bucket
          .file(key, { generation: info.generation })
          .createReadStream({ decompress: false }),
        metadata: metadata({
          contentType: info.contentType,
          contentDisposition: info.contentDisposition,
          contentEncoding: info.contentEncoding,
          contentLanguage: info.contentLanguage,
          cacheControl: info.cacheControl,
          metadata: { ...info.metadata },
        }),
      };
    },
    create(key, fields) {
      return bucket.file(key).createWriteStream({
        metadata: structuredClone(fields),
        preconditionOpts: { ifGenerationMatch: 0 },
        // SDK checksum errors can trigger deletion. Verify by independent SHA-256 readback.
        validation: false,
      });
    },
  };
  return { source, destination };
}
