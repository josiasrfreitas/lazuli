/*
 * Packs the lists that `build-lists.ts` made into the one file the server reads, and prints its
 * size and SHA-256. It sends nothing anywhere:
 *
 *   tsx scripts/lapis-nomes/pack-lists.ts <folder>
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { readTexts } from "../../src/assistant/names/load.js";
import { listPackage, packLists, sha256 } from "../../src/assistant/names/package.js";

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Tell the folder of the lists");
const bytes = packLists(await readTexts(folder));
const target = path.join(folder, path.basename(listPackage.key));
writeFileSync(target, bytes);
const hash = sha256(bytes);
process.stdout.write(
  [
    `file    ${target}`,
    `key     ${listPackage.key}`,
    `bytes   ${String(bytes.length)}`,
    `sha256  ${hash}`,
    hash === listPackage.sha256
      ? "It is the package this version of the code accepts."
      : "The code does NOT accept it: give it a new key and fix both in names/package.ts.",
    "",
  ].join("\n"),
);
