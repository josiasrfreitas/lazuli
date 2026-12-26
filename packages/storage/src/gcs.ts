import { buffer } from "node:stream/consumers";
import { type File, Storage as GoogleStorage } from "@google-cloud/storage";

import type { Storage, StoredFileReference } from "./contracts.js";

export type GcsOptions = {
  provider: "gcs";
  bucket: string;
  legacyBuckets: readonly string[];
};

/** Legacy names are aliases for objects copied to the primary bucket with unchanged keys. */
export function createGcsStorage(
  options: GcsOptions,
  client = new GoogleStorage(),
): Storage & { readonly bucket: string } {
  const bucket = client.bucket(options.bucket);
  const allowed = new Set([options.bucket, ...options.legacyBuckets]);

  function object(reference: StoredFileReference): File {
    if (!reference.key || !reference.bucket)
      throw new Error("Storage requires a bucket and object key.");
    if (!allowed.has(reference.bucket))
      throw new Error("Storage reference is outside configured buckets.");
    return bucket.file(reference.key);
  }

  return {
    bucket: options.bucket,
    async put(file) {
      const reference = { bucket: options.bucket, key: file.key };
      await object(reference).save(Buffer.from(file.bytes), {
        resumable: false,
        metadata: { contentType: file.contentType, cacheControl: "private, no-store" },
      });
      return reference;
    },
    async read(reference) {
      const stream = object(reference).createReadStream({ decompress: false });
      let contentType = "application/octet-stream";
      stream.once("response", (response: Response) => {
        contentType = response.headers.get("content-type") ?? contentType;
      });
      const bytes = await buffer(stream);
      return {
        bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        contentType,
      };
    },
    async remove(reference) {
      await object(reference).delete({ ignoreNotFound: true });
    },
  };
}
