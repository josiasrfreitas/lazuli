/* Reads the lists of the names rule once, at the first question that needs them. */
import { createServiceLogger } from "@lazuli/logging";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { nameListsFolder } from "../config.js";
import { AssistantError } from "../failure.js";
import { createLists, type Counts, type Lists } from "./lists.js";
import { unknownIn } from "./unknown.js";

/** Each list and the fewest rows it has when whole: a cut census would let names through. */
export const listFiles = {
  vocabulary: { file: "vocabulary.tsv", rows: 100_000 },
  first: { file: "ibge-nome.tsv", rows: 14_000 },
  last: { file: "ibge-sobrenome.tsv", rows: 11_000 },
} as const;
type ListError = "folder_not_set" | "list_unreadable" | "list_incomplete";
const logger = createServiceLogger("web");

function refuse(code: ListError): never {
  // Only the code: neither the path nor what the file holds.
  logger.error({ code }, "Assistant name lists unavailable");
  throw new AssistantError("names_unavailable");
}
async function rows(folder: string, key: keyof Counts): Promise<Map<string, number>> {
  const { file, rows: fewest } = listFiles[key];
  const text = await readFile(path.join(folder, file), "utf8").catch(() => null);
  if (text === null) return refuse("list_unreadable");
  const found = new Map<string, number>();
  for (const line of text.split("\n")) {
    const [word, count] = line.split("\t");
    const value = Number(count);
    if (word && count && Number.isFinite(value)) found.set(word, value);
  }
  return found.size < fewest ? refuse("list_incomplete") : found;
}
export async function readLists(folder: string | null): Promise<Lists> {
  if (!folder) return refuse("folder_not_set");
  const [vocabulary, first, last] = await Promise.all([
    rows(folder, "vocabulary"),
    rows(folder, "first"),
    rows(folder, "last"),
  ]);
  const lists = createLists({ vocabulary, first, last });
  warm(lists);
  return lists;
}
/** The patterns are compiled on their first uses, so that no question waits for it. */
function warm(lists: Lists): void {
  // Once for text of one byte a letter and once for the rest, which are compiled apart.
  for (const text of ["quem faltou na rua da escola em 2026?", "quem faltou “hoje” – 10 • 20?"])
    for (let use = 0; use < 2; use++) unknownIn({ text, person: "", other: "\u0000" }, lists);
}

let loaded: Promise<Lists> | undefined;
/** Where the lists come from; a test may replace it. Without them there is no answer at all. */
export const nameLists = {
  read(): Promise<Lists> {
    loaded ??= readLists(nameListsFolder()).catch((error: Error) => {
      // The next question tries again, so putting the files back needs no restart.
      loaded = undefined;
      throw error;
    });
    return loaded;
  },
};
