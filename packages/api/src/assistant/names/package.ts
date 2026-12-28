/* The lists as one file in the private storage, so that they are handed to nobody. */
import { getStorage, type Storage } from "@lazuli/storage";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzipSync } from "node:zlib";

export type ListTexts = { vocabulary: string; first: string; last: string };
export type PackageError = "package_unreadable" | "package_timeout" | "package_altered";
/** New lists go in a new key with their own hash, so that a running version keeps its own. */
export const listPackage = {
  key: "system/assistant-names/v1.json.gz",
  sha256: "e555bc3c82b8ef50f4317bbef733088f425ef07468de75587a312e0f3d0eb6fc",
} as const;
const readingTime = 5000;
const inflate = promisify(gunzip);

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
export function packLists({ vocabulary, first, last }: ListTexts): Uint8Array {
  return gzipSync(JSON.stringify({ vocabulary, first, last }), { level: 9 });
}

type Source = {
  storage: () => Pick<Storage, "read"> & { readonly bucket: string };
  sha256: string;
  time: number;
};
const privateFiles: Source = {
  storage: getStorage,
  sha256: listPackage.sha256,
  time: readingTime,
};
/** The texts of the lists, or why they cannot be used. */
export async function readPackage(
  source: Source = privateFiles,
): Promise<ListTexts | PackageError> {
  const signal = AbortSignal.timeout(source.time);
  let bytes: Uint8Array;
  try {
    const storage = source.storage();
    const reference = { bucket: storage.bucket, key: listPackage.key };
    ({ bytes } = await storage.read(reference, { signal }));
  } catch {
    return signal.aborted ? "package_timeout" : "package_unreadable";
  }
  // Nothing is opened before the hash says it is the file this version was measured with.
  if (sha256(bytes) !== source.sha256) return "package_altered";
  const opened = await inflate(bytes);
  return JSON.parse(opened.toString("utf8")) as ListTexts;
}
