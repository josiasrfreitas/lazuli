import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const EXTENSIONS = [".js", ".mjs", ".ts", ".tsx"];

/** The test files of a tier in a package, relative to it and always in the same order. */
export function listTestFiles(packageDirectory, tier) {
  const testRoot = path.join(packageDirectory, "test");
  if (!existsSync(testRoot)) return [];
  return readdirSync(testRoot, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        EXTENSIONS.some((extension) => entry.name.endsWith(`.${tier}.test${extension}`)),
    )
    .map((entry) => path.relative(packageDirectory, path.join(entry.parentPath, entry.name)))
    .toSorted();
}

/** Every nth file, so that neighbors, which tend to weigh the same, go to different shards. */
export function takeShard(files, shard) {
  if (!shard) return files;
  const [, index, total] = /^([1-9]\d*)\/([1-9]\d*)$/u.exec(shard)?.map(Number) ?? [];
  if (!index || index > total) throw new Error(`Invalid test shard: ${shard}. Use 1/3, 2/3, 3/3.`);
  return files.filter((_file, position) => position % total === index - 1);
}
