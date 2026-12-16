import { randomBytes } from "node:crypto";

const people = [
  "ALUNO",
  "RESPONSAVEL",
  "PAGADOR",
  "PROFESSOR",
  "COLABORADOR",
  "INTERESSADO",
  "CONTATO",
  "FORNECEDOR",
] as const;
const references = ["turma", "semestre", "aula", "parcela", "contrato"] as const;
export type Person = (typeof people)[number];
type Reference = (typeof references)[number];
type Identity = { kind: Person | Reference; id: string };
export type DirectoryEntry = { kind: Person; id: string; name: string };
export type Vault = Record<string, Identity>;
type Cell = string | number | boolean | null;
type Column = {
  name: string;
  type: "text" | "number" | "boolean" | "date";
  person?: Person;
  kind?: "presence" | "birthDate" | "class" | "category" | "private" | "reference" | "time";
  idColumn?: string;
  reference?: Reference;
};
export type Table = {
  name: string;
  columns: readonly Column[];
  rows: readonly Record<string, Cell>[];
};

const marker = new RegExp(
  "(?:" + [...people, ...references].join("|") + ")S?_[\\p{L}\\d_]+",
  "giu",
);
const fold = (value: string) => value.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();
const words = /[\p{L}\p{M}]+/gu;
function aliases(directory: readonly DirectoryEntry[]) {
  const index = new Map<string, DirectoryEntry[]>();
  for (const item of directory) {
    const parts = fold(item.name).match(words);
    if (!parts) continue;
    const first = parts[0]!;
    for (const alias of new Set([
      parts.join(" "),
      first,
      ...parts.slice(1).map((last) => first + " " + last),
    ])) {
      const entries = index.get(alias) ?? [];
      entries.push(item);
      index.set(alias, entries);
    }
  }
  return index;
}

function age(value: Cell, today: string): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/u.test(value) || value > today) return null;
  return (
    Number(today.slice(0, 4)) - Number(value.slice(0, 4)) - Number(today.slice(5) < value.slice(5))
  );
}

function projected(column: Column): Column[] {
  const { name, kind, type, person, reference } = column;
  if (kind === "private") return [];
  if (person) return people.includes(person) ? [{ name, type: "text" }] : [];
  switch (kind) {
    case "birthDate":
      return [{ name, type: "number" }];
    case "reference":
      return reference && references.includes(reference) ? [{ name, type: "text" }] : [];
    case "presence":
    case "category":
    case "class":
    case "time":
      return [{ name, type: "text" }];
    case undefined:
      return ["number", "boolean", "date"].includes(type) ? [{ name, type }] : [];
    default:
      return [];
  }
}

/** One instance per turn. Persist only snapshot() in the private assistant envelope. */
export class Pseudonyms {
  readonly #map = new Map<string, Identity>();
  readonly #reverse = new Map<string, string>();
  readonly #counts = new Map<string, number>();
  readonly #suffix: string;
  readonly #today: string;
  readonly #shared: boolean;
  constructor(options: { today: string; shareTraffic: boolean; vault?: Vault | undefined }) {
    this.#today = options.today;
    this.#shared = options.shareTraffic;
    const entries = Object.entries(options.vault ?? {});
    this.#suffix = entries[0]?.[0].split("_")[2] ?? randomBytes(3).toString("hex");
    for (const [key, { kind, id }] of entries) {
      if (
        ![...people, ...references].includes(kind) ||
        typeof id !== "string" ||
        !/^\w+_\d+_[a-f0-9]{6}$/u.test(key) ||
        this.#token(kind, id) !== key
      )
        throw new Error("Mapa inválido");
    }
  }
  snapshot(): Vault {
    return Object.fromEntries(this.#map);
  }
  #token(kind: Identity["kind"], id: string) {
    const key = kind + ":" + id;
    const existing = this.#reverse.get(key);
    if (existing) return existing;
    const next = (this.#counts.get(kind) ?? 0) + 1;
    const token = [kind.toUpperCase(), String(next).padStart(2, "0"), this.#suffix].join("_");
    this.#counts.set(kind, next);
    this.#map.set(token, { kind, id });
    this.#reverse.set(key, token);
    return token;
  }
  #cell(column: Column, row: Record<string, Cell>): Cell {
    const { name, kind, type, person, idColumn, reference } = column;
    const value = row[name] ?? null;
    const id = kind === "class" && !idColumn ? null : row[idColumn ?? name];
    const entity = person ?? (kind === "class" ? "turma" : reference);
    if (entity) return typeof id === "string" && id ? this.#token(entity, id) : null;
    if (kind === "presence") return value === null || value === "" ? "não" : "sim";
    if (kind === "birthDate") return age(value, this.#today);
    if (kind === "time")
      return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value) ? value : null;
    if (kind === "category")
      return typeof value === "string" ? value.replaceAll(marker, "[oculto]") : null;
    if (type === "date")
      return typeof value === "string" && /^\d{4}-\d\d(?:-\d\d)?$/u.test(value) ? value : null;
    if (type === "number" && typeof value === "number" && Number.isFinite(value)) return value;
    return type === "boolean" && typeof value === "boolean" ? value : null;
  }
  /** Input is a typed detail table. Shared traffic can only use the existing aggregate path. */
  maskPayload(table: Table): Table {
    if (this.#shared) return { name: table.name, columns: [], rows: [] };
    const fields = table.columns.filter((c) => projected(c).length);
    return {
      name: table.name,
      columns: fields.flatMap(projected),
      rows: table.rows.map((row) =>
        Object.fromEntries(fields.map((field) => [field.name, this.#cell(field, row)])),
      ),
    };
  }
  maskText(text: string, directory: readonly DirectoryEntry[]) {
    const index = aliases(directory);
    // Separate conventional business values before the broad phone/document matcher.
    const values: string[] = [];
    const clean = text
      .replace(/[\uE000\uE001]/gu, " ")

      .replaceAll(marker, "[oculto]")
      .replaceAll(
        /\S+@\S+|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b|\S+\.[a-z]{2,5}\b/giu,
        "[oculto]",
      )
      .replaceAll(
        /(?<![\d./-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}(?:\1(?:\d{4}|\d{2}))?|20\d{2}\.[12]|\d{1,2}(?:h|:)\d{2}|R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|\d+(?:,\d+)?%)(?!\d|[./-]\d)/giu,
        (value) => "\uE000" + (values.push(value) - 1) + "\uE001",
      )
      .replaceAll(/(?:\+?\d[\s()./-]*){6,}\d/gu, "[oculto]")
      .replaceAll(/\uE000(\d+)\uE001/gu, (_, i) => values[Number(i)]!)
      .replaceAll(/\b(?:rua|avenida|av\.|travessa|alameda|rodovia)\s+[^;!?\n]+/giu, "[oculto]");
    const matches = [...clean.matchAll(words)];
    let output = "",
      cursor = 0;
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i]!.index;
      let alias = "",
        end = start,
        found: DirectoryEntry[] | undefined;
      for (let j = i; j < matches.length; j++) {
        const part = matches[j]!;
        if (
          j > i &&
          !/^[\s'-]+$/u.test(
            clean.slice(matches[j - 1]!.index + matches[j - 1]![0].length, part.index),
          )
        )
          break;
        alias += (alias ? " " : "") + fold(part[0]);
        const entries = index.get(alias);
        if (entries) {
          found = entries;
          end = part.index + part[0].length;
          i = j;
        }
        if (!found || alias.length > 256) break;
      }
      if (!found) continue;
      if (found.length > 1 && !this.#shared) return { choices: found };
      const item = found[0]!;
      output +=
        clean.slice(cursor, start) + (this.#shared ? "[oculto]" : this.#token(item.kind, item.id));
      cursor = end;
    }
    return { text: output + clean.slice(cursor) };
  }
  /** Buffer a sentence, never a partial token. Resolve only via a fresh authorized read. */
  async *unmaskStream(
    chunks: AsyncIterable<string> | Iterable<string>,
    resolve: (identity: Identity) => Promise<string | null>,
  ) {
    let pending = "";
    for await (const chunk of chunks) {
      pending += chunk;
      for (
        let boundary = pending.search(/[.!?\n]/u);
        boundary >= 0;
        boundary = pending.search(/[.!?\n]/u)
      ) {
        const sentence = pending.slice(0, boundary + 1);
        pending = pending.slice(boundary + 1);
        const visible = await this.#sentence(sentence, resolve);
        if (visible) yield visible;
      }
    }
    if (pending) {
      const visible = await this.#sentence(pending, resolve);
      if (visible) yield visible;
    }
  }
  async #sentence(text: string, resolve: (identity: Identity) => Promise<string | null>) {
    let output = "",
      cursor = 0;
    for (const match of text.matchAll(marker)) {
      const raw = match[0];
      const token = raw.replace(/s_/iu, "_").replace(/(?<=_[a-f0-9]{6})s$/iu, "");
      const item = this.#map.get(token);
      if (!item || this.#shared) return "";
      const name = references.some((kind) => kind === item.kind)
        ? item.kind + " " + token.split("_")[1]
        : await resolve(item);
      if (!name || name.match(marker)) return "";
      output += text.slice(cursor, match.index) + name;
      cursor = match.index + raw.length;
    }
    return output + text.slice(cursor);
  }
}
