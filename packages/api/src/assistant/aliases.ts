import { classDirectory, classNameFields } from "./class-names.js";
import {
  components,
  foreignSurname,
  fragments,
  minimumNameLength,
  namesSomebody,
  personalName,
} from "./name-parts.js";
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
  for (const row of await tx.student.findMany({ where, select }))
    entries.set(row.id, {
      name: row.fullName,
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
/** The words of stages and tracks: after a name, "Upper" is a course and not a surname. */
export async function courseWords(tx: TransactionClient): Promise<Set<string>> {
  const named = { where: { deletedAt: null }, select: { name: true } };
  const rows = [...(await tx.stage.findMany(named)), ...(await tx.track.findMany(named))];
  return new Set(rows.flatMap(({ name }) => components(name)));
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
    readonly book: AliasBook & {
      literals?: Map<string, string>;
      /** Words of the catalog's stages and tracks, which are not surnames. */
      courseWords?: ReadonlySet<string>;
    },
    readonly entries: Directory,
  ) {
    this.literals = book.literals ?? new Map<string, string>();
    this.indexDocuments();
    for (const [id, token] of book.ids) {
      if (token.startsWith("BUSCA_")) this.searches.set(token, id);
      if (token.startsWith("PESSOA_") && id.startsWith("PESSOA_"))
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
      return (
        key !== undefined && searchMatches(normalize(name), { key, prefix, salt: this.book.salt })
      );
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
  mask(text: string, offered?: ReadonlySet<string>): string {
    const clean = text
      .normalize("NFKC")
      .replaceAll(/\S+@\S+/gu, hidden)
      .replaceAll(
        /\b(come[cç](?:a|am|ando) com|inicia(?:m)? com|cont[eé]m|nome com|sobrenome)\s+["“']?([\p{L}]+)["”']?/giu,
        (...parts: string[]) => String(parts[1]) + " " + this.marker("BUSCA", parts[2] ?? ""),
      );
    const masked = substitute(clean, {
      options: matchingTerms(this.entries, clean),
      choice: (ids, mention) => this.choice(ids, { ...mention, offered }),
      stranger: (found, matchAt) => this.stranger(found, matchAt),
      missing: (name) => this.missing(name),
    });
    return redactContacts(
      masked
        .replaceAll(
          /\b(negociadora?)\s+(?![A-Z_]+_\d+)([\p{L}\p{M}]+(?:\s+(?!(?:em|entre|no|na|desde|durante|até|para|por|hoje)\b)[\p{L}\p{M}]+)*)/giu,
          (...parts: string[]) => String(parts[1]) + " " + this.missing(parts[2] ?? ""),
        )
        .replaceAll(
          /\b(alun[oa]|professora?|pagador[a]?|responsável|estudante|interessad[oa])\s+(\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)*)/gu,
          (...parts: string[]) => String(parts[1]) + " " + this.missing(parts[2] ?? ""),
        ),
    );
  }
  /** The length of a surname, after the name found, that belongs to none of the people found. */
  private stranger({ ids, rest, ...mention }: Found, matchAt: MatchAt): number {
    const found = [...ids].flatMap((id) => this.entries.get(id) ?? []);
    const people = found.filter(({ kind }) => kind !== "TURMA" && kind !== "DOCUMENTO");
    if (people.length === 0 || /\p{N}/u.test(mention.literal) || ordinaryWord(mention)) return 0;
    const own = new Set(
      people.flatMap(({ name, formerNames = [] }) =>
        [name, ...formerNames].flatMap((part) => components(part)),
      ),
    );
    return foreignSurname(rest, (word, start) => {
      const parts = components(word);
      if (parts.some((part) => own.has(part) || this.book.courseWords?.has(part))) return false;
      const next = matchAt(start);
      return !next || !this.beginsName(next, { start, word });
    });
  }
  private missing(name: string): string {
    return this.marker("PESSOA_NAO_LOCALIZADA", name);
  }
  /** Whether a class or somebody's name begins at this word, so that it is not a surname. */
  private beginsName(
    { ids, end }: Match,
    { start, word }: { start: number; word: string },
  ): boolean {
    if (end > start + word.length) return true;
    return [...ids].some((id) => {
      const entry = this.entries.get(id);
      if (!entry || entry.kind === "TURMA") return true;
      const names = [entry.name, ...(entry.formerNames ?? [])];
      return names.some((name) => components(name)[0] === components(word)[0]);
    });
  }
  private marker(kind: string, literal: string): string {
    const term = normalize(literal);
    const key = kind + ":" + String(term.length) + ":" + documentKey(term, this.book.salt);
    const value =
      this.book.ids.get(key) ??
      kind + "_" + String(this.book.ids.size + 1).padStart(ordinalWidth, "0");
    this.book.ids.set(key, value);
    if (kind === "BUSCA") this.searches.set(value, key);
    else this.literals.set(value, literal);
    return value;
  }
  private choice(ids: Set<string>, mention: Mention): string {
    const visible = new Set(
      [...ids].filter((id) => !id.startsWith(privatePrefix) && !this.entries.get(id)?.maskOnly),
    );
    if (visible.size === 0) return this.marker("PESSOA_NAO_LOCALIZADA", mention.literal);
    return this.select(visible, mention);
  }
  private select(ids: Set<string>, { before, literal, offered }: Mention): string {
    const kinds = new Set(Array.from(ids, (id) => this.entries.get(id)?.kind));
    const requested = roleAtEnd(before, kinds);
    if (requested && !kinds.has(requested))
      return (
        this.marker("PESSOA_NAO_LOCALIZADA", literal) +
        " [sem correspondência como " +
        requested +
        ", consta como " +
        [...kinds].join(", ") +
        "]"
      );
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
    const narrowed = this.narrow(candidates, { literal, offered });
    const choices = narrowed.slice(0, maxChoices).map((group) => {
      const tokens = group
        .map((id) => {
          const token = this.token(id);
          this.book.mentions.add(token);
          return token;
        })
        .join(", ");
      return group.length === 1 ? tokens : "[Mesma pessoa nos papéis " + tokens + "]";
    });
    if (choices.length === 1) return choices.join("");
    return (
      this.marker("PESSOA_AMBIGUA", literal) +
      " [Escolha entre " +
      choices.join("; ") +
      (candidates.length > maxChoices ? " e outras opções" : "") +
      "]"
    );
  }
  private narrow(
    groups: string[][],
    { literal, offered }: Pick<Mention, "literal" | "offered">,
  ): string[][] {
    if (!offered?.size || groups.length < 2) return groups;
    const exact = groups.filter((group) =>
      group.some((id) => compact(this.entries.get(id)!.name) === compact(literal)),
    );
    if (exact.length === 1) return exact;
    const matches = groups.filter((group) =>
      group.some((id) => offered.has(this.book.ids.get(id) ?? "")),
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
    const translated = text.replaceAll(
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

type Mention = { before: string; literal: string; offered?: ReadonlySet<string> | undefined };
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
type Match = { ids: Set<string>; end: number };
/** What is written from a place in the rest of the text, when it is a registered name. */
type MatchAt = (start: number) => Match | undefined;
type Found = Omit<Mention, "offered"> & { ids: Set<string>; rest: string };
type Choices = {
  options: Map<string, Set<string>>;
  choice: (ids: Set<string>, mention: Mention) => string;
  stranger: (found: Found, matchAt: MatchAt) => number;
  missing: (literal: string) => string;
};
/** The longest registered name written from each word on. */
function matcher(text: string, options: Choices["options"]): MatchAt {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
  const places = new Map(words.map(({ index }, position) => [index, position]));
  let longest = 0;
  for (const key of options.keys()) longest = Math.max(longest, key.length);
  return (start) => {
    let key = "",
      match: Match | undefined;
    for (let position = places.get(start) ?? words.length; ; position++) {
      const next = words[position];
      key += compact(next?.[0] ?? "");
      if (!next || key.length > longest) return match;
      const ids = options.get(key);
      if (ids) match = { ids, end: next.index + next[0].length };
    }
  };
}
function substitute(text: string, { options, choice, stranger, missing }: Choices): string {
  const matchAt = matcher(text, options);
  let output = "",
    cursor = 0;
  for (const { index } of text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
    if (index < cursor) continue;
    const match = matchAt(index);
    if (!match) continue;
    const { ids, end } = match;
    const mention = { literal: text.slice(index, end), before: normalize(text.slice(0, index)) };
    const extra = stranger({ ids, rest: text.slice(end), ...mention }, (start) => {
      const next = matchAt(end + start);
      return next && { ids: next.ids, end: next.end - end };
    });
    output += text.slice(cursor, index);
    output += extra > 0 ? missing(text.slice(index, end + extra)) : choice(ids, mention);
    cursor = end + extra;
  }
  return output + text.slice(cursor);
}
// Bullets separate lists too: only the shape of a Brazilian phone, with at least one of them, is one.
const bullet = "[•·∙‧・●]";
// Bounded, so that a long run of spaces costs nothing.
const separator = String.raw`\s{0,3}(?:${bullet}\s{0,3}|[-.]\s{0,3})?`;
const bulletedPhone = new RegExp(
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
  return options;
}

function ordinaryWord({ before, literal }: Mention): boolean {
  return (
    (literal === "clara" && /\b(?:de forma|resposta|de maneira)$/u.test(before)) ||
    (literal === "vitória" && /\buma$/u.test(before)) ||
    (literal === "rosa" && /\bquadro$/u.test(before))
  );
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
