/* Reads the lists of the names rule once, at the first question that needs them. */
import { createServiceLogger } from "@lazuli/logging";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { nameListsFolder } from "../config.js";
import { AssistantError } from "../failure.js";
import { createLists, type Lists } from "./lists.js";
import { readPackage, type ListTexts, type PackageError } from "./package.js";
import { unknownIn } from "./unknown.js";

/** Each list and the fewest rows it has when whole: a cut census would let names through. */
export const listFiles = {
  vocabulary: { file: "vocabulary.tsv", rows: 100_000 },
  first: { file: "ibge-nome.tsv", rows: 14_000 },
  last: { file: "ibge-sobrenome.tsv", rows: 11_000 },
} as const;
type ListError = "list_unreadable" | "list_incomplete" | PackageError;
const logger = createServiceLogger("web");

function refuse(code: ListError): never {
  // Only the code: neither the path nor what the file holds.
  logger.error({ code }, "Assistant name lists unavailable");
  throw new AssistantError("names_unavailable");
}
function rows(text: string, fewest: number): Map<string, number> {
  const found = new Map<string, number>();
  for (const line of text.split("\n")) {
    const [word, count] = line.split("\t");
    const value = Number(count);
    if (word && count && Number.isFinite(value)) found.set(word, value);
  }
  return found.size < fewest ? refuse("list_incomplete") : found;
}
function build(texts: ListTexts): Lists {
  const lists = createLists({
    vocabulary: rows(texts.vocabulary, listFiles.vocabulary.rows),
    first: rows(texts.first, listFiles.first.rows),
    last: rows(texts.last, listFiles.last.rows),
  });
  warm(lists);
  return lists;
}
export async function readTexts(folder: string): Promise<ListTexts> {
  const read = (key: keyof ListTexts): Promise<string> =>
    readFile(path.join(folder, listFiles[key].file), "utf8").catch(() => refuse("list_unreadable"));
  const [vocabulary, first, last] = await Promise.all([
    read("vocabulary"),
    read("first"),
    read("last"),
  ]);
  return { vocabulary, first, last };
}
/** The lists of a folder, for tests and local machines. */
export async function readLists(folder: string): Promise<Lists> {
  return build(await readTexts(folder));
}
/** The lists of the private storage, which is where the server has them. */
export async function storedLists(read: typeof readPackage = readPackage): Promise<Lists> {
  const texts = await read();
  return typeof texts === "string" ? refuse(texts) : build(texts);
}
/** The patterns are compiled on their first uses, so that no question waits for it. */
function warm(lists: Lists): void {
  // Once for text of one byte a letter and once for the rest, which are compiled apart.
  for (const text of ["quem faltou na rua da escola em 2026?", "quem faltou “hoje” – 10 • 20?"])
    for (let use = 0; use < 2; use++) unknownIn({ text, person: "", other: "\u0000" }, lists);
}

/** Reads once and keeps what it read; a failure is not kept, so the next question tries again. */
export function readOnce(load: () => Promise<Lists>): () => Promise<Lists> {
  let loaded: Promise<Lists> | undefined;
  return () => {
    loaded ??= load().catch((error: Error) => {
      loaded = undefined;
      throw error;
    });
    return loaded;
  };
}

/** Where the lists come from; a test may replace it. Without them there is no answer at all. */
export const nameLists = {
  read: readOnce(() => {
    const folder = nameListsFolder();
    return folder ? readLists(folder) : storedLists();
  }),
};
