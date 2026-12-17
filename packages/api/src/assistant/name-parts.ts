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

// The next word when it is written as a surname: capitalized, after at most one connector. A number
// after it makes it a code ("Essentials 1"), and an acronym is not a name.
const surname =
  /^(?:[ \t]+|-)(?:d(?:[aeo]|[ao]s)[ \t]+)?((?:\p{L}['’])?\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)*)(?![\p{L}\p{N}_])(?![ \t]+\d)/u;
const capitalized = new Set(
  (
    "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro " +
    "segunda terca quarta quinta sexta sabado domingo seg ter qua qui sex sab dom " +
    "pix boleto cartao credito debito dinheiro natal pascoa carnaval " +
    "quanto quantos quantas qual quais quando como onde deve tem esta pagou faltou"
  ).split(" "),
);

/** How far the surname of somebody else goes after a registered name; zero when there is none. */
export function foreignSurname(
  text: string,
  isOther: (word: string, start: number) => boolean,
): number {
  let end = 0;
  for (;;) {
    const match = surname.exec(text.slice(end));
    const word = match?.[1];
    if (!match || !word || capitalized.has(normalize(word))) return end;
    if (!isOther(word, end + match[0].length - word.length)) return end;
    end += match[0].length;
  }
}

const afterNegotiator =
  "em entre no na nos nas desde durante até ate para por pelo pela hoje ontem agora este esse neste nesse " +
  "que quem qual quais quanto quantos quanta quantas quando como onde mais menos ainda já ja não nao também tambem " +
  "fez faz fechou fecha negociou negocia renegociou registrou recebeu recebe cobrou atendeu abriu deu conseguiu " +
  "perdeu tem teve tinha está tá ta foi ficou vai pode deve precisa acordo acordos";
const word = String.raw`(?![\p{L}\p{M}])`;
const stop = `(?:(?:${afterNegotiator.replaceAll(" ", "|")})${word}|com\\s+(?:mais|menos|maior|menor|acordos?)${word})`;
const negotiator = new RegExp(
  String.raw`\b(negociadora?)\s+(?![A-Z_]+_\d+|(?:d[aeo]s?|e|com)${word})(?!${stop})([\p{L}\p{M}'’-]+(?:\s+(?!${stop})[\p{L}\p{M}'’-]+)*)`,
  "giu",
);
const pastTense = /\s\p{Ll}+(?:ou|eu|iu|[aei]ram)(?![\p{L}\p{M}]).*$/su;

/** Hides the name written after "negociador" and keeps the question that follows it. */
export function maskNegotiator(text: string, mark: (name: string) => string): string {
  return text.replaceAll(negotiator, (_match, role: string, words: string) => {
    // After a capitalized name, a lowercase verb that is not in the list still ends it.
    const name = /^\p{Lu}/u.test(words) ? words.replace(pastTense, "") : words;
    return role + " " + mark(name) + words.slice(name.length);
  });
}
