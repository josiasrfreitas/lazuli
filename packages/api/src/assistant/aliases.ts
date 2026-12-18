import { classDirectory, classNameFields } from "./class-names.js";
import {
  components,
  fragments,
  minimumNameLength,
  namesSomebody,
  personalName,
} from "./name-parts.js";
import { createHmac, randomBytes } from "node:crypto";
import { AssistantError } from "./failure.js";
import type { HiddenTerm } from "./answer.js";
import type { Lists } from "./names/lists.js";
import { hiddenContact, Sealed, withoutSeals } from "./names/sealed.js";
import { unknownIn } from "./names/unknown.js";
import { readable } from "./names/typed.js";
import { plain } from "./names/words.js";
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
export type Protected = { text: string; hidden: HiddenTerm[] };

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
  /** Keys of the terms the person let through in this conversation; never the terms. */
  released: Set<string>;
};
export function createAliasBook(): AliasBook {
  return {
    mentions: new Set(),
    reads: new Map(),
    ids: new Map(),
    released: new Set(),
    salt: randomBytes(keyBytes).toString("hex"),
  };
}
const ordinalWidth = 3;
const maxChoices = 8;
/** From this length on, a surname is recognized inside a longer word: "wunschdeve". */
const gluedLength = 5;
function documentKey(value: string, salt: string): string {
  return createHmac("sha256", salt).update(value).digest("hex");
}
export class Aliases implements References {
  private readonly searches = new Map<string, string>();
  readonly documents = new Map<string, string>();
  readonly stages = new Map<string, string>();
  readonly names = new Map<string, string>();
  private readonly literals: Map<string, string>;
  /** What `mask` took out of the last question without knowing whose it is. */
  private taken: HiddenTerm[] = [];
  constructor(
    readonly book: AliasBook & { literals?: Map<string, string> },
    readonly entries: Directory,
  ) {
    this.literals = book.literals ?? new Map<string, string>();
    this.indexDocuments();
    for (const [id, token] of book.ids) {
      if (token.startsWith("BUSCA_")) this.searches.set(token, id);
      const unnamed = standIn(token, id);
      if (unnamed) this.literals.set(token, this.literals.get(token) ?? unnamed);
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
  /** Every word of every registered name, the former ones included. */
  private nameParts(): ReadonlySet<string> {
    this.protectedTerms ??= new Set(
      [...this.entries.values()].flatMap((entry) =>
        entry.kind === "TURMA" || entry.kind === "DOCUMENTO"
          ? []
          : [entry.name, ...(entry.formerNames ?? [])].flatMap((name) =>
              components(personalName(name)),
            ),
      ),
    );
    return this.protectedTerms;
  }
  /** Holds part of a registered name that is no everyday word, as "wunsch" is and "rosa" is not. */
  private registered(literal: string, lists: Lists): boolean {
    const words = components(literal);
    const inside = (part: string): boolean =>
      words.some((word) => word === part || (part.length >= gluedLength && word.includes(part)));
    return [...this.nameParts()].some((part) => inside(part) && lists.reading(part) === "hidden");
  }
  containsName(code: string): boolean {
    const terms = this.nameParts();
    const parts = code
      .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
      .replaceAll(/([A-Z])([A-Z][a-z])/gu, "$1 $2");
    return components(parts).some((part) => part.length >= minimumNameLength && terms.has(part));
  }
  /** The whole protection: registered people become codes, then only known words go on. */
  protect(
    text: string,
    options: { lists: Lists; offered?: ReadonlySet<string>; release?: readonly string[] },
  ): Protected {
    const { release = [] } = options;
    if (release.length > 0) this.release(release, this.hideUnknown(text, options).hidden);
    return this.hideUnknown(text, options);
  }
  /** Only what this very question hid as a term: a contact, whatever it is called, never. */
  private release(wanted: readonly string[], hidden: HiddenTerm[]): void {
    const open = new Set(
      hidden.filter((term) => term.releasable).map((term) => this.termKey(term.text)),
    );
    const keys = wanted.map((term) => this.termKey(term));
    if (keys.some((key) => !open.has(key) && !this.book.released.has(key)))
      throw new AssistantError("release_refused");
    for (const key of keys) this.book.released.add(key);
  }
  private termKey(literal: string): string {
    return documentKey(plain(literal).replaceAll(/[^\p{L}\p{N}]+/gu, " "), this.book.salt);
  }
  private hideUnknown(
    text: string,
    { lists, offered }: { lists: Lists; offered?: ReadonlySet<string> },
  ): Protected {
    const clean = readable(withoutSeals(text));
    const sealed = new Sealed(this.mask(clean, offered));
    const hidden = this.taken;
    const { text: whole } = sealed.codes;
    let output = "",
      cursor = 0;
    for (const cut of sealed.whole(unknownIn(sealed.codes, lists))) {
      const { start, end, contact } = cut;
      const literal = sealed.open(cut, (value) => this.typed(value));
      const releasable = !contact && !sealed.holds(cut) && !this.registered(literal, lists);
      if (releasable && this.book.released.has(this.termKey(literal))) continue;
      // An underscore beside a code would join the two in one word, which no answer could read.
      output += sealed.open({ start: cursor, end: start }).replace(/(?<!_)_+$/u, " ");
      hidden.push({ text: literal, releasable });
      output += contact ? hiddenContact : this.marker("TERMO", literal);
      cursor = end;
      while (whole[cursor] === "_") cursor++;
      if (cursor > end) output += " ";
    }
    return {
      text: output + sealed.open({ start: cursor, end: whole.length }),
      hidden: [...new Map(hidden.map((term) => [term.text, term])).values()].toSorted(
        (left, right) => clean.indexOf(left.text) - clean.indexOf(right.text),
      ),
    };
  }
  /** The words behind a code inside a hidden address, for the person who typed them. */
  private typed(value: string): string {
    return this.deliver(aliasPattern.exec(value)?.[0] ?? "").text;
  }
  private hideContact(literal: string): string {
    this.taken.push({ text: literal.trim(), releasable: false });
    return hiddenContact;
  }
  /** Takes out registered people and what has the shape of a contact. Alone it is not enough. */
  mask(text: string, offered?: ReadonlySet<string>): string {
    this.taken = [];
    const clean = text
      .normalize("NFKC")
      .replaceAll(/\S+@\S+/gu, (literal) => this.hideContact(literal))
      .replaceAll(
        /\b(come[cç](?:a|am|ando) com|inicia(?:m)? com|cont[eé]m|nome com|sobrenome)\s+["“']?([\p{L}]+)["”']?/giu,
        (...parts: string[]) => String(parts[1]) + " " + this.marker("BUSCA", parts[2] ?? ""),
      );
    const masked = substitute(clean, {
      options: matchingTerms(this.entries, clean),
      choice: (ids, mention) => this.choice(ids, { ...mention, offered }),
    });
    return redactContacts(
      masked
        .replaceAll(
          /\b(negociadora?)\s+(?![A-Z_]+_\d+)([\p{L}\p{M}]+(?:\s+(?!(?:em|entre|no|na|desde|durante|até|para|por|hoje)\b)[\p{L}\p{M}]+)*)/giu,
          (...parts: string[]) =>
            String(parts[1]) + " " + this.marker("PESSOA_NAO_LOCALIZADA", parts[2] ?? ""),
        )
        .replaceAll(
          /\b(alun[oa]|professora?|pagador[a]?|responsável|estudante|interessad[oa])\s+(\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)*)/gu,
          (...parts: string[]) =>
            String(parts[1]) + " " + this.marker("PESSOA_NAO_LOCALIZADA", parts[2] ?? ""),
        ),
      (literal) => this.hideContact(literal),
    );
  }
  private marker(kind: string, literal: string): string {
    const term = normalize(literal);
    const key = kind + ":" + String(term.length) + ":" + documentKey(term, this.book.salt);
    const value =
      this.book.ids.get(key) ??
      kind + "_" + String(this.book.ids.size + 1).padStart(ordinalWidth, "0");
    this.book.ids.set(key, value);
    if (kind === "BUSCA") this.searches.set(value, key);
    this.literals.set(value, literal);
    if (kind === "PESSOA_NAO_LOCALIZADA") this.taken.push({ text: literal, releasable: false });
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

type Hide = (literal: string) => string;
/** What is said of something typed in an earlier question: the words themselves are not kept. */
function standIn(token: string, id: string): string | undefined {
  if (token.startsWith("TERMO_")) return "esse termo";
  return /^(?:PESSOA|BUSCA)_/u.test(token) && /^(?:PESSOA|BUSCA)[_:]/u.test(id)
    ? "esse nome"
    : undefined;
}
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
function redactContacts(text: string, hide: Hide): string {
  // Keep dates, currency and existing references separate from adjacent phone numbers.
  const values: string[] = [];
  return text
    .replaceAll(/[\uE000\uE001]/gu, " ")
    .replaceAll(
      /(?<![\d./-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}\1(?:\d{4}|\d{2})|R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|[a-z]+_\d{1,6}|r\d{1,6})(?!\d|[./-]\d)/giu,
      (value) => "\uE000" + String(values.push(value) - 1) + "\uE001",
    )
    .replaceAll(bulletedPhone, hide)
    .replaceAll(/\+?\(?(?:\d[\s()./‐‑‒–—-]*){6,}\d/gu, hide)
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
