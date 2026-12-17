import { normalize } from "./sources/contract.js";

export const minimumNameLength = 3;
const connector = /^(?:d[ao]s?|de|e)$/u;
export function components(name: string): string[] {
  return (normalize(name).match(/[\p{L}]+/gu) ?? []).filter((word) => !connector.test(word));
}

const roleWords =
  /^[^\p{L}]*(?:(?:professora?|profa?|docente|teacher|alun[oa]|estudante|respons[aá]vel)(?![\p{L}\p{M}])[^\p{L}\p{N}]*)+/iu;
const provisional = /^(?:(?:on-?line|presencial)[^\p{L}\p{N}]*)*a definir(?![\p{L}\p{M}])/iu;

/**
 * The part of a registered name that may stand for the person by itself. A role written in front of
 * the name is an everyday word of the questions, and a provisional record ("Professor — a definir")
 * names nobody: only its whole name refers to it.
 */
export function personalName(name: string): string {
  const own = name
    .normalize("NFC")
    .replace(roleWords, "")
    .replace(/\([^)]{0,60}a definir\)/iu, "");
  return provisional.test(own) ? "" : own;
}

/** A record called only "Professor" would otherwise take the word out of every question. */
export function namesSomebody(name: string): boolean {
  if (name.normalize("NFC").replace(roleWords, "") === "") return false;
  return components(name).some((part) => part.length >= minimumNameLength);
}

function surnameContext(before: string, word: string): boolean {
  if (
    /\b(?:professora?|profa?\.?|docente|alun[oa]|estudante|pagadora?|responsavel|interessad[oa]|negociadora?|chamad[oa]|nome|da|do|sobre|quanto|a|o)$/u.test(
      before,
    )
  )
    return true;
  return /^\p{Lu}/u.test(word);
}

function extendName(
  parts: string[],
  {
    remaining,
    term,
    index,
    out,
  }: {
    remaining: { key: string }[];
    term: string;
    index: number;
    out: string[];
  },
): void {
  let substantial = term.length >= minimumNameLength;
  for (const next of remaining) {
    term += next.key;
    if (connector.test(next.key)) continue;
    index = parts.indexOf(next.key, index + 1);
    if (index === -1) break;
    substantial ||= next.key.length >= minimumNameLength;
    if (substantial) out.push(term);
  }
}

// Generate only the ordered subsequences present in the question, never a power set.
export function fragments(text: string): (name: string) => string[] {
  const words = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu), (match) => ({
    key: normalize(match[0]),
    surname: surnameContext(normalize(text.slice(0, match.index)), match[0]),
  }));
  return (name) => {
    const parts = components(name);
    const out: string[] = [];
    for (const [start, word] of words.entries()) {
      const index = parts.indexOf(word.key);
      if (index === -1) continue;
      const term = word.key;
      if (term.length >= minimumNameLength && (index === 0 || words.length === 1 || word.surname))
        out.push(term);
      extendName(parts, { remaining: words.slice(start + 1), term, index, out });
    }
    return out;
  };
}
