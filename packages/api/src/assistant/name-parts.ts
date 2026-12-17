import { normalize, type PersonKind } from "./sources/contract.js";

export const minimumNameLength = 3;
const connector = /^(?:d[ao]s?|de|e)$/u;
export function components(name: string): string[] {
  return (normalize(name).match(/[\p{L}]+/gu) ?? []).filter((word) => !connector.test(word));
}

const roles = new Map<string, PersonKind>();
const terms: Record<PersonKind, string[]> = {
  PROFESSOR: ["professor", "professora", "prof", "docente", "titular", "substituto", "substituta"],
  ALUNO: ["aluno", "aluna", "estudante"],
  INTERESSADO: ["interessado", "interessada"],
  RESPONSAVEL: ["responsavel"],
  PAGADOR: ["pagador", "pagadora"],
  COLABORADOR: ["negociador", "negociadora", "colaborador", "colaboradora"],
};
for (const [kind, words] of Object.entries(terms)) {
  for (const word of words) roles.set(word, kind as PersonKind);
}
export function roleAtEnd(
  before: string,
  kinds?: ReadonlySet<PersonKind | "TURMA" | "DOCUMENTO" | undefined>,
): PersonKind | undefined {
  const role = roles.get(before.slice(before.lastIndexOf(" ") + 1));
  return role === "COLABORADOR" && kinds?.has("PROFESSOR") ? "PROFESSOR" : role;
}

const boundaries = new Set(
  (
    "a o os as um uma uns umas em no na nos nas ao aos por pelo pela pelos pelas para com sem entre desde durante ate de da do das dos e ou que qual quais quem " +
    "quando como onde quantos quantas quanto quanta hoje ontem amanha agora este esta esse essa deste desta nesse nessa " +
    "fez faz tem teve tinha e foi foram esta estava vem veio vai faltou deve paga pagou pode precisa quer atende deu estuda saiu " +
    "ativo ativa inativo inativa matriculado matriculada pendente novo nova habitual atual mais menos ainda ja nao " +
    "turma aula aulas manha tarde noite horario escola mes ano semana semestre dia dias valor saldo contrato mensalidade material acordo telefone contato nome"
  ).split(" "),
);

type NameIndex = { full: ReadonlySet<string>; longest: number };

export function nameIndex(names: readonly string[]): NameIndex {
  const full = new Set(names.map((name) => normalize(name)));
  let longest = 0;
  for (const name of full) longest = Math.max(longest, name.length);
  return { full, longest };
}

// Match whole words, including surnames that also happen to be everyday words.
function knownLength(tail: string, index: NameIndex): number {
  let end = 0;
  for (const part of tail.matchAll(/[\p{L}\p{M}]+/gu)) {
    const stop = part.index + part[0].length;
    if (stop > index.longest) break;
    const prefix = tail.slice(0, stop);
    if (index.full.has(normalize(prefix))) end = stop;
  }
  return end;
}

type Masking = { index: NameIndex; mark: (name: string, contact: boolean) => string };

function nameLength(
  tail: string,
  { search, index }: { search: boolean; index: NameIndex },
): number {
  const known = knownLength(tail, index);
  // A single first name may also begin an unknown compound name.
  if (known && (/\s/u.test(tail.slice(0, known)) || !/^\s+\p{L}/u.test(tail.slice(known))))
    return known;
  return inferredLength(tail, { search, known });
}

function stopsMention(key: string, end: number): boolean {
  return !end || !connector.test(key) || key === "e";
}

// A lower-case past-tense predicate followed by a complement ends an unknown mention.
function startsPredicate(
  tail: string,
  { end, known, match }: { end: number; known: number; match: RegExpExecArray },
): boolean {
  return (
    end > 0 &&
    tail.slice(end, match.index).trim() === "" &&
    (known === end || /\s/u.test(tail.slice(0, end))) &&
    /^\p{Ll}+(?:ou|eu|iu|[aei]ram)$/u.test(match[0]) &&
    /^\s+\p{L}/u.test(tail.slice(match.index + match[0].length))
  );
}

function continuesName(gap: string, word: string): boolean {
  return /^[\s'-]*$/u.test(gap) && !/[\p{N}_]/u.test(word);
}

function inferredLength(
  tail: string,
  { search, known }: { search: boolean; known: number },
): number {
  let end = 0,
    cursor = 0;
  for (const match of tail.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
    if (!continuesName(tail.slice(cursor, match.index), match[0])) break;
    cursor = match.index + match[0].length;
    const key = normalize(match[0]);
    if (!end && search) {
      end = cursor;
      continue;
    }
    if (roles.has(key) || boundaries.has(key)) {
      if (stopsMention(key, end)) break;
      continue;
    }
    if (!search && startsPredicate(tail, { end, known, match })) break;
    end = cursor;
  }
  return end;
}

export function maskSearch(text: string, options: Masking): string {
  const pattern =
    /\b(?:come[cç](?:a|am|ando) com|inicia(?:m)? com|cont[eé]m|nome com|sobrenome)\s+["“']?/giu;
  return maskAfter(text, { pattern, search: true, ...options });
}

function maskAfter(
  text: string,
  {
    pattern,
    mark,
    index,
    search = false,
  }: {
    index: NameIndex;
    pattern: RegExp;
    mark: (name: string, contact: boolean) => string;
    search?: boolean;
  },
): string {
  let output = "",
    cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index + match[0].length;
    if (start <= cursor) continue;
    const length = nameLength(text.slice(start), { search, index });
    if (!length) continue;
    output +=
      text.slice(cursor, start) +
      mark(text.slice(start, start + length), /^contato /iu.test(match[0]));
    cursor = start + length;
  }
  return output + text.slice(cursor);
}

const roleWords = [...roles.keys()].map((word) => word.replace("responsavel", "respons[aá]vel"));
const introduction = new RegExp(
  String.raw`\b(?:${roleWords.join("|")}|chamad[oa]|contato (?:[eé]|com|de|da|do)|telefone (?:de|da|do)|quando vem [ao]|quem [eé] [ao])\s+["“']?`,
  "giu",
);
export function maskUnknownNames(text: string, options: Masking): string {
  return maskAfter(text, { pattern: introduction, ...options });
}

function surnameContext(before: string, word: string): boolean {
  return (
    !!roleAtEnd(before) ||
    /\b(?:chamad[oa]|nome|da|do|sobre|quanto|a|o)$/u.test(before) ||
    /^\p{Lu}/u.test(word)
  );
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
      if (
        (term.length >= minimumNameLength || (parts.length === 1 && term.length > 1)) &&
        ((index === 0 && term.length >= minimumNameLength) || words.length === 1 || word.surname)
      )
        out.push(term);
      extendName(parts, { remaining: words.slice(start + 1), term, index, out });
    }
    return out;
  };
}
