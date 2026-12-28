/* What a word says by itself, before its neighbours are looked at. */
import type { Lists } from "./lists.js";
import { plain, schoolWords } from "./words.js";

export type State = "pass" | "doubtful" | "acronym" | "hidden" | "contact" | "person" | "other";

const shortestFix = 5;
const endings = ["", "a", "o", "e"];
const codeLike =
  /^(?:\d{1,4}(?:h|hs|hrs?|min|mins|x|k|m|mil|am|pm|o|a|os|as|º|ª|ºs|ªs)?\d{0,2}|\p{L}{1,2}\d{1,3}|\p{L}\d\p{L})$/u;

const plainCode = /^(?:\p{N}+|.)$/u;

/** One letter more, less, changed or out of place. */
function oneApart(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1 || left === right) return false;
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  const [one, other] = [left.slice(start), right.slice(start)];
  const [oneRest, otherRest] = [one.slice(1), other.slice(1)];
  if (oneRest === otherRest || oneRest === other || one === otherRest) return true;
  const swapped = one.startsWith(other.charAt(1)) && other.startsWith(one.charAt(1));
  return swapped && oneRest.slice(1) === otherRest.slice(1);
}
/** "matricla": a word of the school with one slip passes as it was written. */
function slip(word: string): boolean {
  if (word.length < shortestFix) return false;
  for (const known of schoolWords)
    if (known.length >= shortestFix && oneApart(word, known)) return true;
  return false;
}
/** "aulinha": the plain word behind a diminutive, when the census has nobody called so. */
function diminutive(word: string, lists: Lists): boolean {
  const stem = /^(\p{L}{3,}?)(?:z?inh|z?ã?o?zinh)[oa]s?$/u.exec(word)?.[1];
  if (stem === undefined) return false;
  const forms = endings.map((end) => stem + end);
  const known = forms.filter((form) => lists.reading(form) === "known");
  return known.length > 0 && forms.every((form) => known.includes(form) || !lists.named(form));
}
/** "aulas", "refazer", "muuuito": the plain word behind another form of it. */
function behind(word: string, lists: Lists): boolean {
  const isKnown = (form: string): boolean => lists.reading(form) === "known";
  const single = word.replaceAll(/(\p{L})\1+/gu, "$1");
  if (single !== word && isKnown(single) && !lists.named(single)) return true;
  const others = [
    word.replace(/e?s$/u, ""),
    word.replace(/s$/u, ""),
    word.replace(/^(?:re|des|pre)/u, ""),
    // "parcelou", "agendando"
    word.replace(/(?:ou|aram|avam?|ando|ad[oa]s?|ei|amos)$/u, "ar"),
  ];
  const forms = others.flatMap((other) => [other, other.replace(/a$/u, "o")]);
  return (
    (word.length > shortestFix && forms.some((form) => isKnown(form))) || diminutive(word, lists)
  );
}
export function alone(word: string, lists: Lists): State {
  if (plainCode.test(word) || codeLike.test(word)) return "pass";
  const bare = /^(\p{L}+)\d{1,4}$/u.exec(word)?.[1] ?? word;
  const reading = lists.reading(bare);
  if (reading === "doubtful") return reading;
  if (reading === "known") return "pass";
  return !lists.named(word) && (slip(word) || behind(word, lists)) ? "pass" : "hidden";
}
/** "TDAH", "API": a few capitals inside a sentence that is not all in capitals. Beside a name it is one. */
export function acronym(literal: string, { text, lists }: { text: string; lists: Lists }): boolean {
  return /^\p{Lu}{2,5}$/u.test(literal) && /\p{Ll}{2}/u.test(text) && !lists.named(plain(literal));
}
