/* Reads the lists of build-lists.ts and decides, once, how each word is taken. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  chatWords,
  classroomEnglish,
  doubtful,
  goOn,
  namesAfterAll,
  neverNames,
  nicknames,
  places,
  schoolWords,
  states,
} from "./words.js";

/** `known` passes, `doubtful` passes unless something says it names a person, `hidden` does not. */
export type Reading = "known" | "doubtful" | "hidden";
export type Lists = {
  reading: (word: string) => Reading;
  /** A word many people have as a first name, so it may open a name. */
  opens: (word: string) => boolean;
  /** A word the census has as a first name at all: enough after "a mãe da". */
  first: (word: string) => boolean;
  /** A word that is above all a surname. */
  closes: (word: string) => boolean;
  /** A known word that is a surname too, and after a name is read as one. */
  follows: (word: string) => boolean;
  /** Some person in the census has it. */
  named: (word: string) => boolean;
};

/** From this many people on, a word of the dictionary is a name unless listed by hand. */
const manyFirst = 3000;
const manyLast = 15_000;
/** Below that, it is a name when it is written far less than it is worn. */
const wornMore = 3;

function rows(path: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const [word, count] = line.split("\t");
    if (word) found.set(word, Number(count));
  }
  return found;
}

export function readLists(folder: string): Lists {
  const first = rows(join(folder, "ibge-nome.tsv"));
  const last = rows(join(folder, "ibge-sobrenome.tsv"));
  const ours = [schoolWords, classroomEnglish, chatWords, places, states, neverNames];
  const known = new Set<string>();
  const surnames = new Set<string>();
  for (const [word, written] of rows(join(folder, "vocabulary.tsv"))) {
    const firsts = first.get(word) ?? 0;
    const lasts = last.get(word) ?? 0;
    const everybody = firsts >= manyFirst || lasts >= manyLast || namesAfterAll.has(word);
    const rare = Math.max(firsts, lasts) > written * wornMore;
    if (!everybody && !rare) known.add(word);
    // A rare surname that is also a word: "barreira", "horta", "vinagre".
    else if (!everybody && lasts > firsts) surnames.add(word);
  }
  return {
    reading: (word) => {
      if (nicknames.has(word)) return "hidden";
      if (doubtful.has(word) && !namesAfterAll.has(word)) return "doubtful";
      if (known.has(word) || ours.some((list) => list.has(word))) return "known";
      return surnames.has(word) ? "doubtful" : "hidden";
    },
    opens: (word) => (first.get(word) ?? 0) >= manyFirst,
    first: (word) => first.has(word),
    closes: (word) => (last.get(word) ?? 0) > (first.get(word) ?? 0),
    follows: (word) => last.has(word) && !goOn.has(word) && !schoolWords.has(word),
    named: (word) => first.has(word) || last.has(word) || nicknames.has(word),
  };
}
