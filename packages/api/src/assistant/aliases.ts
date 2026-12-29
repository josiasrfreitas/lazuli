import { classDirectory, classNameFields } from "./class-names.js";
import {
  components,
  fragments,
  minimumNameLength,
  namesSomebody,
  personalName,
} from "./name-parts.js";
import {
  classCodeOwner,
  nicknames,
  noTeacher,
  opensName,
  ordinaryWord,
  prefixContext,
  siblingAhead,
  surnameAfter,
  withoutBrackets,
} from "./name-context.js";
import { createHmac, randomBytes } from "node:crypto";
import { personDocuments } from "../students/documents.js";
import type { TransactionClient } from "@lazuli/db";
import {
  aliasPattern,
  type PersonKind,
  normalize,
  type References,
  type Source,
} from "./sources/contract.js";

type Entry = {
  sourceId?: string;
  maskOnly?: boolean;
  formerNames?: string[];
  related?: Set<string>;
  guardian?: string | null;
  cpf?: string | null;
  name: string;
  kind: PersonKind | "TURMA" | "DOCUMENTO";
  documents?: (string | null)[];
};
type Directory = Map<string, Entry>;
export type Revealed = { text: string; unknown: readonly string[] };

export async function directory(tx: TransactionClient, sources: Source[]): Promise<Directory> {
  const entries: Directory = new Map();
  const where = { deletedAt: null };
  const select = {
    id: true,
    fullName: true,
    documentType: true,
    documentNumber: true,
    additionalRg: true,
  };
  for (const row of await tx.student.findMany({ where, select: { ...select, guardianId: true } }))
    entries.set(row.id, {
      name: row.fullName,
      guardian: row.guardianId,
      cpf: personDocuments(row).cpf,
      kind: "ALUNO",
      documents: [row.documentNumber, row.additionalRg],
    });
  for (const row of await tx.guardian.findMany({
    where: { ...where, students: { some: where } },
    select,
  }))
    entries.set(row.id, {
      name: row.fullName,
      cpf: personDocuments(row).cpf,
      kind: "RESPONSAVEL",
      documents: [row.documentNumber, row.additionalRg],
    });
  const classes = await tx.class.findMany({ where, select: classNameFields });
  for (const [id, entry] of classDirectory(classes)) entries.set(id, entry);
  if (sources.some((source) => source.columns.professor)) {
    const teachers = await tx.user.findMany({
      where: { ...where, OR: [{ role: "TEACHER" }, { teacherProfile: { is: where } }] },
      select: { id: true, name: true },
    });
    for (const row of teachers) entries.set(row.id, { name: row.name, kind: "PROFESSOR" });
  }
  if (sources.some((source) => source.columns.pagador)) {
    await addPayers(tx, entries);
  }
  await addSourcePeople(tx, { sources, entries });
  await addPrivateNames(tx, entries);
  return entries;
}
async function addSourcePeople(
  tx: TransactionClient,
  { sources, entries }: { sources: Source[]; entries: Directory },
): Promise<void> {
  const providers = new Set(
    sources.flatMap((source) => Object.values(source.columns).map((column) => column.people)),
  );
  for (const provider of providers) {
    if (!provider) continue;
    for (const { id, scope, ...entry } of await provider(tx)) {
      if (scope) {
        entries.set(scope + ":" + id, { ...entry, sourceId: id });
        continue;
      }
      const existing = entries.get(id);
      if (!existing) entries.set(id, entry);
      else if (entry.formerNames) {
        existing.formerNames = entry.formerNames;
      }
    }
  }
}
// Separate keys prevent masking-only names from becoming readable references.
const privatePrefix = "private:";
async function addPrivateNames(tx: TransactionClient, entries: Directory): Promise<void> {
  const users = await tx.user.findMany({ select: { id: true, name: true } });
  const guardians = await tx.guardian.findMany({ select: { id: true, fullName: true } });
  for (const { id, name } of users)
    if (!entries.has(id)) entries.set(privatePrefix + id, { name, kind: "COLABORADOR" });
  for (const { id, fullName } of guardians)
    if (!entries.has(id)) entries.set(privatePrefix + id, { name: fullName, kind: "RESPONSAVEL" });
}
async function addPayers(tx: TransactionClient, entries: Directory): Promise<void> {
  const where = { deletedAt: null };
  const payers = await tx.payer.findMany({
    where,
    select: {
      id: true,
      name: true,
      taxId: true,
      documentType: true,
      documentNumber: true,
      additionalRg: true,
    },
  });
  for (const row of payers)
    entries.set(row.id, {
      name: row.name,
      kind: "PAGADOR",
      related: new Set(),
      cpf: personDocuments(row).cpf ?? row.taxId,
      documents: [row.taxId, row.documentNumber, row.additionalRg],
    });
  const contracts = await tx.contract.findMany({
    where,
    select: { payerId: true, studentId: true, student: { select: { guardianId: true } } },
  });
  for (const { payerId, studentId, student } of contracts) {
    const links = entries.get(payerId)?.related;
    links?.add(studentId);
    if (student.guardianId) links?.add(student.guardianId);
  }
}

// Conversation state stores opaque value keys, never a CPF or a name.
const keyBytes = 32;
export type AliasBook = {
  mentions: Set<string>;
  reads: Map<string, Set<string>>;
  ids: Map<string, string>;
  salt: string;
};
export function createAliasBook(): AliasBook {
  return {
    mentions: new Set(),
    reads: new Map(),
    ids: new Map(),
    salt: randomBytes(keyBytes).toString("hex"),
  };
}
const ordinalWidth = 3;
const maxChoices = 8;
function documentKey(value: string, salt: string): string {
  return createHmac("sha256", salt).update(value).digest("hex");
}
export class Aliases implements References {
  private readonly searches = new Map<string, string>();
  readonly documents = new Map<string, string>();
  readonly stages = new Map<string, string>();
  readonly names = new Map<string, string>();
  private readonly literals: Map<string, string>;
  constructor(
    readonly book: AliasBook & { literals?: Map<string, string> },
    readonly entries: Directory,
  ) {
    this.literals = book.literals ?? new Map<string, string>();
    this.indexDocuments();
    for (const [id, token] of book.ids) {
      if (token.startsWith("BUSCA_")) this.searches.set(token, id);
      if (/^(?:PESSOA|BUSCA)_/u.test(token) && /^(?:PESSOA|BUSCA)[_:]/u.test(id))
        this.literals.set(token, this.literals.get(token) ?? "esse nome");
      const entry = entries.get(id);
      if (entry) this.names.set(token, entry.maskOnly ? "Ex-colaborador" : entry.name);
    }
  }
  private indexDocuments(): void {
    const { entries, book } = this;
    for (const [id, entry] of entries) {
      if (entry.kind === "PAGADOR") continue;
      const digits = entry.cpf?.normalize("NFKC").replaceAll(/\D/gu, "");
      if (!digits || !/^\d{11}$/u.test(digits)) continue;
      const key = documentKey(digits, book.salt);
      this.documents.set(id, key);
      entries.set(key, {
        name: digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/u, "$1.$2.$3-$4"),
        kind: "DOCUMENTO",
      });
    }
  }
  token(sourceId: string, column?: string): string {
    const scoped = column && column + ":" + sourceId;
    const id = scoped && this.entries.has(scoped) ? scoped : sourceId;
    const entry = this.entries.get(id);
    const value =
      this.book.ids.get(id) ??
      (entry?.kind ?? "REF") + "_" + String(this.book.ids.size + 1).padStart(ordinalWidth, "0");
    this.book.ids.set(id, value);
    if (entry) this.names.set(value, entry.maskOnly ? "Ex-colaborador" : entry.name);
    return value;
  }
  document(id: string): string | null {
    const key = this.documents.get(id);
    return key ? this.token(key) : null;
  }
  personIds(token: string): readonly string[] {
    if (!this.personRef(token)) return [];
    return [...this.book.ids]
      .filter(([, value]) => value === token)
      .map(([id]) => this.entries.get(id)?.sourceId ?? id);
  }
  personRef(value: string): string | undefined {
    const token = value.toUpperCase();
    return this.names.has(token) && !/^(?:DOCUMENTO|TURMA|REF)_/u.test(token) ? token : undefined;
  }
  private granted(token: string): boolean {
    return (
      this.book.mentions.has(token) ||
      [...this.book.reads.values()].some((tokens) => tokens.has(token))
    );
  }
  equivalentPerson(token: string, role: string): string | undefined {
    if (!this.granted(token)) return;
    const id = this.personIds(token).find((key) => !key.startsWith(privatePrefix));
    if (!id) return;
    let match: string | undefined;
    for (const [other, candidate] of this.book.ids) {
      if (this.entries.get(other)?.kind !== role || other.startsWith(privatePrefix)) continue;
      if (!this.samePerson(id, other) || !this.granted(candidate)) continue;
      if (match) return;
      match = candidate;
    }
    return match;
  }
  matchesName(...[value, term, prefix]: Parameters<References["matchesName"]>): boolean {
    const name = this.names.get(String(value));
    if (!name) return false;
    if (term.startsWith("BUSCA_")) {
      const key = this.searches.get(term);
      if (!key) return false;
      const nickname = key.startsWith("BUSCA_PREFIXO:");
      return searchMatches(normalize(nickname ? personalName(name) : name), {
        key,
        prefix: nickname || prefix,
        salt: this.book.salt,
      });
    }
    if (this.personRef(term)) return value === this.personRef(term);
    return prefix
      ? normalize(name).startsWith(normalize(term))
      : normalize(name).includes(normalize(term));
  }
  private protectedTerms?: Set<string>;
  containsName(code: string): boolean {
    this.protectedTerms ??= new Set(
      [...this.entries.values()].flatMap((entry) =>
        entry.kind === "TURMA" || entry.kind === "DOCUMENTO"
          ? []
          : components(personalName(entry.name)),
      ),
    );
    const terms = this.protectedTerms;
    const parts = code
      .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
      .replaceAll(/([A-Z])([A-Z][a-z])/gu, "$1 $2");
    return components(parts).some((part) => part.length >= minimumNameLength && terms.has(part));
  }
  mask(text: string, hints?: NameHints): string {
    const prior = hints && "has" in hints ? { offered: hints } : hints;
    const clean = text
      .normalize("NFKC")
      .replaceAll(/\S+@\S+/gu, hidden)
      .replaceAll(
        /\b(come[cç](?:a|am|ando) com|inicia(?:m)? com|cont[eé]m|nome com|sobrenome)\s+["“']?([\p{L}]+)["”']?/giu,
        (...parts: string[]) => String(parts[1]) + " " + this.marker("BUSCA", parts[2] ?? ""),
      );
    const options = matchingTerms(this.entries, clean);
    this.previousClasses(clean, options);
    const masked = substitute(clean, {
      options,
      choice: (ids, mention) => this.choice(ids, { ...mention, ...prior }),
    });
    return redactContacts(
      this.maskPrefixes(masked)
        .replaceAll(
          /\b(negociadora?)\s+(?![A-Z_]+_\d+)([\p{L}\p{M}]+(?:\s+(?!(?:em|entre|no|na|desde|durante|até|para|por|hoje)\b)[\p{L}\p{M}]+)*)/giu,
          (...parts: string[]) =>
            String(parts[1]) + " " + this.marker("PESSOA_NAO_LOCALIZADA", parts[2] ?? ""),
        )
        .replaceAll(
          /\b(alun[oa]|professora?|pagador[a]?|responsável|estudante|interessad[oa])\s+(\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)*)/gu,
          (...parts: string[]) =>
            String(parts[1]) +
            " " +
            this.marker("PESSOA_NAO_LOCALIZADA", parts[2] ?? "") +
            (parts[1]?.startsWith("professor") ? noTeacher : ""),
        ),
    );
  }
  // A nickname is a search, never a grant. Resolve it in the requested
  // source so its authorization and role filters still apply.
  private maskPrefixes(text: string): string {
    return text.replaceAll(
      /(?<![\p{L}\p{N}_])[\p{L}\p{M}]{2,6}(?![\p{L}\p{M}\p{N}_])/gu,
      (word: string, index: number) => {
        const before = normalize(text.slice(0, index));
        const written = normalize(word);
        const term = this.nickname(written) ?? written;
        if (term === written && !/^\p{Lu}[\p{Ll}\p{M}]{1,4}$/u.test(word)) return word;
        if (!prefixContext(written, before)) return word;
        if (!this.opensSomebody(term, word)) return word;
        return (
          this.search("BUSCA_PREFIXO", { literal: word, term }) +
          " [apelido, use nomeComeca e responda com a referência encontrada]"
        );
      },
    );
  }
  private opensSomebody(term: string, typed: string): boolean {
    return [...this.entries].some(([id, entry]) => {
      if (entry.maskOnly || id.startsWith(privatePrefix)) return false;
      if (entry.kind === "TURMA" || entry.kind === "DOCUMENTO") return false;
      const first = components(personalName(entry.name))[0];
      return first && first.length > typed.length && first.startsWith(term);
    });
  }
  /** "Bia" opens no name of its own: it stands for Beatriz, when the school has one. */
  private nickname(word: string): string | undefined {
    const name = nicknames.get(word);
    return name && this.opensSomebody(name, word) ? name : undefined;
  }
  private previousClasses(text: string, options: Map<string, Set<string>>): void {
    // A short class code is also a stage. Resolve only an explicit return
    // to a previously mentioned class, never a general stage query.
    for (const [, code] of text.matchAll(
      /\b(?:turma|(?:volte|volta|voltando|retorne|retornando)\s+(?:à|a|na|para a))\s+([a-z]+\d+)\b/giu,
    )) {
      const key = compact(code!);
      if (options.has(key)) continue;
      const ids = new Set<string>();
      for (const [id, token] of this.book.ids) {
        if (!token.startsWith("TURMA_") || !this.book.mentions.has(token)) continue;
        const entry = this.entries.get(id);
        if (
          entry &&
          [entry.name, ...(entry.formerNames ?? [])].some(
            (name) => compact(name.split("-")[0]!) === key,
          )
        )
          ids.add(id);
      }
      if (ids.size > 0) options.set(key, ids);
    }
  }
  private marker(kind: string, literal: string): string {
    return this.search(kind, { literal, term: normalize(literal) });
  }
  private search(kind: string, { literal, term }: { literal: string; term: string }): string {
    const key = kind + ":" + String(term.length) + ":" + documentKey(term, this.book.salt);
    const label = kind === "BUSCA_PREFIXO" ? "BUSCA" : kind;
    const value =
      this.book.ids.get(key) ??
      label + "_" + String(this.book.ids.size + 1).padStart(ordinalWidth, "0");
    this.book.ids.set(key, value);
    if (label === "BUSCA") this.searches.set(value, key);
    this.literals.set(value, literal);
    return value;
  }
  private choice(ids: Set<string>, mention: Mention): string {
    const visible = new Set(
      [...ids].filter((id) => !id.startsWith(privatePrefix) && !this.entries.get(id)?.maskOnly),
    );
    if (visible.size === 0) return this.marker("PESSOA_NAO_LOCALIZADA", mention.literal);
    return this.select(visible, mention);
  }
  private select(ids: Set<string>, mention: Mention): string {
    const { before, literal } = mention;
    const kinds = new Set(Array.from(ids, (id) => this.entries.get(id)?.kind));
    const requested = roleAtEnd(before, kinds);
    if (requested && !kinds.has(requested)) {
      return (
        this.marker("PESSOA_NAO_LOCALIZADA", literal) +
        " [sem correspondência como " +
        requested +
        ", consta como " +
        [...kinds].join(", ") +
        "]"
      );
    }
    if (!requested && ordinaryWord({ before, literal })) return literal;
    const groups: string[][] = [];
    for (const id of ids) {
      const person = groups.find((group) => group.every((member) => this.samePerson(id, member)));
      if (person) person.push(id);
      else groups.push([id]);
    }
    const candidates = groups.filter(
      (group) => !requested || group.some((id) => this.entries.get(id)?.kind === requested),
    );
    const narrowed = this.narrow(candidates, mention);
    const alone = narrowed.length === 1;
    const choices = narrowed.slice(0, maxChoices).map((group) => {
      const tokens = group.map((id) => {
        const token = this.token(id);
        this.book.mentions.add(token);
        return token;
      });
      if (tokens.length === 1) return tokens[0]!;
      if (alone) return "[Mesma pessoa nos papéis " + tokens.join(", ") + "]";
      // Among several people, one reference for each: roles side by side read as another person.
      const role = group.findIndex((id) => this.entries.get(id)?.kind === requested);
      return tokens[Math.max(role, 0)]!;
    });
    if (choices.length === 1) return choices.join("");
    return (
      this.marker("PESSOA_AMBIGUA", literal) +
      " [Escolha entre " +
      choices.join("; ") +
      (narrowed.length > maxChoices ? " e outras opções" : "") +
      "] [Só o que a conversa diz da pessoa (papel, turma, família) distingue. Confira nas leituras. O fato perguntado não identifica ninguém.]" +
      classOwner(before, kinds)
    );
  }
  private narrow(groups: string[][], mention: Mention): string[][] {
    if (groups.length < 2) return groups;
    const { literal, offered } = mention;
    const exact = groups.filter((group) =>
      group.some((id) => compact(this.entries.get(id)!.name) === compact(literal)),
    );
    if (exact.length === 1 && (offered?.size || components(literal).length > 1)) return exact;
    const prior = this.bySentence(this.byFirstName(groups, mention), mention);
    if (!offered?.size) return prior;
    const matches = groups.filter((group) =>
      group.some((id) => offered.has(this.book.ids.get(id) ?? "")),
    );
    return matches.length === 1 ? matches : prior;
  }
  /** The sentence itself may leave one person: whose sibling it is, or who teaches the class. */
  private bySentence(groups: string[][], { before, settled }: Mention): string[][] {
    if (groups.length < 2) return groups;
    const kept = groups.filter((group) =>
      group.some((id) => {
        const { kind, guardian } = this.entries.get(id)!;
        if (classCodeOwner(before)) return kind === "PROFESSOR";
        return Boolean(guardian) && siblingAhead(before) && this.guardians(settled).has(guardian!);
      }),
    );
    return kept.length === 1 ? kept : groups;
  }
  private guardians(settled: Mention["settled"]): Set<string> {
    const found = new Set<string>();
    for (const [id, token] of this.book.ids) {
      const guardian = settled?.has(token) && this.entries.get(id)?.guardian;
      if (guardian) found.add(guardian);
    }
    return found;
  }
  private byFirstName(
    groups: string[][],
    { literal, settled }: Pick<Mention, "literal" | "settled">,
  ): string[][] {
    if (!settled?.size) return groups;
    const matches = groups.filter((group) =>
      group.some((id) => {
        const token = this.book.ids.get(id);
        if (!token || !this.book.mentions.has(token) || !settled.has(token)) return false;
        return opensName(literal, personalName(this.entries.get(id)!.name));
      }),
    );
    return matches.length === 1 ? matches : groups;
  }
  private samePerson(left: string, right: string): boolean {
    const first = this.entries.get(left);
    const second = this.entries.get(right);
    if (!first || !second || first.kind === second.kind) return false;
    if (first.cpf && second.cpf) return compact(first.cpf) === compact(second.cpf);
    return (
      normalize(first.name) === normalize(second.name) &&
      Boolean(first.related?.has(right) || second.related?.has(left))
    );
  }
  deliver(text: string): Revealed {
    const missing = new Set<string>();
    const translated = withoutBrackets(text).replaceAll(
      new RegExp(String.raw`\b${aliasPattern.source}\b`, "giu"),
      (value) => {
        const token = value.toUpperCase();
        const literal = this.literals.get(token);
        if (literal) return literal;
        const name = this.granted(token) ? this.names.get(token) : undefined;
        if (name) return name;
        missing.add(value);
        return "";
      },
    );
    return { text: missing.size > 0 ? "" : translated, unknown: [...missing] };
  }
}

const hidden = "[contato não localizado]";
function compact(value: string): string {
  return normalize(value.normalize("NFKC")).replaceAll(/[^\p{L}\p{N}]/gu, "");
}

type PriorNames = {
  offered?: ReadonlySet<string> | undefined;
  settled?: ReadonlySet<string> | undefined;
};
export type NameHints = ReadonlySet<string> | PriorNames;
type Mention = { before: string; literal: string } & PriorNames;
function searchMatches(
  name: string,
  { key, prefix, salt }: { key: string; prefix: boolean; salt: string },
): boolean {
  const [, size, hash] = key.split(":");
  const length = Number(size);
  const last = prefix ? 0 : name.length - length;
  for (let start = 0; start <= last; start++) {
    if (documentKey(name.slice(start, start + length), salt) === hash) return true;
  }
  return false;
}
/** "A turma do Marcos" usually names who teaches it, but may also name a student. */
function classOwner(before: string, kinds: ReadonlySet<Entry["kind"] | undefined>): string {
  return /\bturmas? d[oa]$/u.test(before) && !kinds.has("PROFESSOR")
    ? " [Nenhum docente com esse nome entre os professores disponíveis. Se a frase fala de quem dá aula, diga isso primeiro.]"
    : "";
}

function roleAtEnd(
  before: string,
  kinds: ReadonlySet<Entry["kind"] | undefined>,
): PersonKind | undefined {
  if (/\bnegociadora?$/u.test(before)) return kinds.has("PROFESSOR") ? "PROFESSOR" : "COLABORADOR";
  if (/\b(?:professora?|profa?\.?|docente)$/u.test(before)) return "PROFESSOR";
  if (/\b(?:alun[oa]|estudante)$/u.test(before)) return "ALUNO";
  if (/\binteressad[oa]$/u.test(before)) return "INTERESSADO";
  if (/\bpagadora?$/u.test(before)) return "PAGADOR";
  if (/\bresponsavel$/u.test(before)) return "RESPONSAVEL";
  return undefined;
}
function substitute(
  text: string,
  {
    options,
    choice,
  }: { options: Map<string, Set<string>>; choice: (ids: Set<string>, mention: Mention) => string },
): string {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
  let output = "",
    cursor = 0;
  let longest = 0;
  for (const key of options.keys()) longest = Math.max(longest, key.length);
  for (const [startIndex, word] of words.entries()) {
    if (word.index < cursor) continue;
    let key = "",
      end = word.index,
      found: Set<string> | undefined;
    for (let position = startIndex; position < words.length; position++) {
      const next = words[position]!;
      key += compact(next[0]);
      if (key.length > longest) break;
      const ids = options.get(key);
      if (ids) {
        found = ids;
        end = next.index + next[0].length;
      }
    }
    if (found) {
      output +=
        text.slice(cursor, word.index) +
        choice(found, {
          literal: text.slice(word.index, end),
          before: normalize(text.slice(0, word.index)),
        });
      cursor = end;
    }
  }
  return output + text.slice(cursor);
}
// Bullets separate lists too: only the shape of a Brazilian phone, with at least one of them, is one.
const bullet = "[•·∙‧・●]";
// Bounded, so that a long run of spaces costs nothing.
const separator = String.raw`\s{0,3}(?:${bullet}\s{0,3}|[-.]\s{0,3})?`;
/** A phone written with bullets between the digits. Exported to test that it reads in linear time. */
export const bulletedPhone = new RegExp(
  String.raw`(?<!\d|\d\s{0,3}${bullet}\s{0,3})(?=[+()\d\s.-]{1,40}${bullet})` +
    String.raw`(?:(?:\+?55${separator})?(?:\(?\d{2}\)?${separator})?9\d{4}${separator}\d{4}` +
    String.raw`|(?:\+?55${separator}\(?\d{2}\)?|\(\d{2}\))${separator}\d{4}${separator}\d{4})` +
    String.raw`(?!\d|\s{0,3}${bullet}\s{0,3}\d)`,
  "gu",
);
function redactContacts(text: string): string {
  // Keep dates, currency and existing references separate from adjacent phone numbers.
  const values: string[] = [];
  return text
    .replaceAll(/[\uE000\uE001]/gu, " ")
    .replaceAll(
      /(?<![\d./-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}\1(?:\d{4}|\d{2})|R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|[a-z]+_\d{1,6}|r\d{1,6})(?!\d|[./-]\d)/giu,
      (value) => "\uE000" + String(values.push(value) - 1) + "\uE001",
    )
    .replaceAll(bulletedPhone, hidden)
    .replaceAll(/\+?\(?(?:\d[\s()./‐‑‒–—-]*){6,}\d/gu, hidden)
    .replaceAll(
      /\uE000(\d+)\uE001/gu,
      (match: string, index: string) => values[Number(index)] ?? match,
    );
}

function matchingTerms(entries: Directory, text: string): Map<string, Set<string>> {
  const partial = fragments(text);
  const options = new Map<string, Set<string>>();
  for (const [id, entry] of entries) {
    if (entry.kind === "DOCUMENTO") continue;
    const terms = [
      ...searchTerms(entry),
      ...(entry.formerNames ?? []).flatMap((name) => searchTerms({ ...entry, name })),
    ];
    if (entry.kind !== "TURMA") terms.push(...partial(personalName(entry.name)));
    for (const term of terms) {
      const key = compact(term ?? "");
      if (!key) continue;
      const ids = options.get(key) ?? new Set<string>();
      ids.add(id);
      options.set(key, ids);
    }
  }
  protectUnmatchedNames(text, { entries, options });
  return options;
}

function protectUnmatchedNames(
  text: string,
  { entries, options }: { entries: Directory; options: Map<string, Set<string>> },
): void {
  // A known first name followed by a surname nobody of that name has: the complete name is
  // missing. Never grant or offer the people who only share a part of it.
  for (const [, literal, first, last] of text.matchAll(
    /(?<![\p{L}\p{M}])(?=(([\p{L}\p{M}]+)\s+([\p{L}\p{M}]+)(?![\p{L}\p{M}\p{N}_])))/gu,
  )) {
    const key = compact(literal!);
    const known = options.get(compact(first!));
    if (options.has(key) || !known || !surnameAfter(last!)) continue;
    if ([...known].some((id) => opensName(first!, personalName(entries.get(id)!.name))))
      options.set(key, new Set());
  }
}

function searchTerms(entry: Entry): (string | null)[] {
  const terms = [...(entry.documents ?? [])];
  if (entry.kind === "TURMA" || namesSomebody(entry.name)) terms.push(entry.name);
  const [first, ...rest] = personalName(entry.name).match(/[\p{L}\p{M}]+/gu) ?? [];
  if (first && entry.kind !== "TURMA") {
    if (first.length >= minimumNameLength) terms.push(first);
    for (const last of rest)
      if (Math.max(first.length, last.length) >= minimumNameLength) terms.push(first + " " + last);
  }
  return terms;
}
