/* Decides, once, how each word is taken. The lists themselves stay outside the repository. */
import {
  acronyms,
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
/** How often each word is written, and how many people have it as first name and as surname. */
export type Counts = Record<"vocabulary" | "first" | "last", ReadonlyMap<string, number>>;

/** From this many people on, a word of the dictionary is a name unless listed by hand. */
const manyFirst = 3000;
const manyLast = 15_000;
/** Below that, it is a name when it is written far less than it is worn. */
const wornMore = 3;

function sorted({ vocabulary, first, last }: Counts): Record<"known" | "surnames", Set<string>> {
  const known = new Set<string>();
  const surnames = new Set<string>();
  for (const [word, written] of vocabulary) {
    const firsts = first.get(word) ?? 0;
    const lasts = last.get(word) ?? 0;
    if (firsts >= manyFirst || lasts >= manyLast || namesAfterAll.has(word)) continue;
    if (Math.max(firsts, lasts) <= written * wornMore) known.add(word);
    // A rare surname that is also a word: "barreira", "horta", "vinagre".
    else if (lasts > firsts) surnames.add(word);
  }
  return { known, surnames };
}
export function createLists(counts: Counts): Lists {
  const { first, last } = counts;
  const { known, surnames } = sorted(counts);
  const ours = [schoolWords, acronyms, classroomEnglish, chatWords, places, states, neverNames];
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
    follows: (word) =>
      last.has(word) && !goOn.has(word) && !schoolWords.has(word) && !acronyms.has(word),
    named: (word) => first.has(word) || last.has(word) || nicknames.has(word),
  };
}
