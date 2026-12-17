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
/** Words of the school's questions: never a surname, and the only ones kept after a negotiator. */
const ordinary = new Set(
  (
    "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro " +
    "segunda terca quarta quinta sexta sabado domingo seg ter qua qui sex sab dom " +
    "pix boleto cartao credito debito dinheiro natal pascoa carnaval turma turmas sala livro livros " +
    "quanto quantos quanta quantas qual quais quando como onde que quem mais menos maior menor ainda ja nao tambem " +
    "fez faz fizeram fechou fecha negociou negocia renegociou renegocia registrou registra recebeu recebe cobrou cobra " +
    "atendeu atende abriu abre deu conseguiu perdeu tem teve tinha esta ta foi ficou vai pode deve precisa pagou faltou " +
    "acordo acordos parcela parcelas mensalidade mensalidades contrato contratos material boletos valor valores total " +
    "reais saldo desconto descontos juros multa atraso atrasado atrasados vencido vencidos aberto ano mes semana semestre " +
    "aluno aluna alunos responsavel responsaveis pagador pagadores escola e ou o a os as um uma com de da do das dos " +
    "este esse esta essa neste nesse ontem agora hoje"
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
    if (!match || !word || ordinary.has(normalize(word))) return end;
    if (!isOther(word, end + match[0].length - word.length)) return end;
    end += match[0].length;
  }
}

const reach =
  /\b(negociadora?\s+)((?![A-Z_]+_\d)[\p{L}\p{M}'’-]+(?:\s+(?!(?:em|entre|no|na|desde|durante|até|para|por|hoje)\b|[A-Z_]+_\d)[\p{L}\p{M}'’-]+)*)/giu;
const oneWord = /[\p{L}\p{M}'’-]+/gu;
const preposition = /^d(?:[aeo]|[ao]s)$/iu;

type Run = { start: number; end: number };
/** Words that are not ordinary, joined by at most one connector: "lina das flores". */
function unknownRuns(words: string): Run[] {
  const runs: Run[] = [];
  let open: Run | undefined,
    connected = false;
  for (const { 0: word, index } of words.matchAll(oneWord)) {
    if (ordinary.has(normalize(word))) {
      connected = open !== undefined && !connected && preposition.test(word);
      if (!connected) open = undefined;
      continue;
    }
    if (!open) runs.push((open = { start: index, end: index }));
    open.end = index + word.length;
    connected = false;
  }
  return runs;
}
/** Keeps the ordinary words that follow "negociador" and hides every run of other ones. */
export function maskNegotiator(text: string, mark: (name: string) => string): string {
  return text.replaceAll(reach, (_match, role: string, words: string) => {
    let output = "",
      cursor = 0;
    for (const { start, end } of unknownRuns(words)) {
      output += words.slice(cursor, start) + mark(words.slice(start, end));
      cursor = end;
    }
    return role + output + words.slice(cursor);
  });
}
