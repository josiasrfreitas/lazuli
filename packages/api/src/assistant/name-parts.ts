import { normalize } from "./sources/contract.js";

export const minimumNameLength = 3;
const connector = /^(?:d[ao]s?|de|e)$/u;
export function components(name: string): string[] {
  return (normalize(name).match(/[\p{L}]+/gu) ?? []).filter((word) => !connector.test(word));
}

function surnameContext(before: string, word: string): boolean {
  if (
    /\b(?:professora?|prof|docente|alun[oa]|estudante|pagadora?|responsavel|interessad[oa]|negociadora?|chamad[oa]|nome|da|do|sobre|quanto|a|o)$/u.test(
      before,
    )
  )
    return true;
  return /^\p{Lu}/u.test(word) && before.length > 0 && !/[.!?]$/u.test(before);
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
      let index = parts.indexOf(word.key);
      if (index < 0) continue;
      let term = word.key;
      let substantial = term.length >= minimumNameLength;
      if (substantial && (index === 0 || word.surname)) out.push(term);
      for (const next of words.slice(start + 1)) {
        term += next.key;
        if (connector.test(next.key)) continue;
        index = parts.indexOf(next.key, index + 1);
        if (index < 0) break;
        substantial ||= next.key.length >= minimumNameLength;
        if (substantial) out.push(term);
      }
    }
    return out;
  };
}
