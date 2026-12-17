import type { TransactionClient } from "@lazuli/db";
import { normalize, type References, type Source } from "./sources/contract.js";

type Entry = { name: string; kind: string; documents?: (string | null)[] };
type Directory = Map<string, Entry>;
export type Revealed = { text: string; unknown: readonly string[] };

export async function directory(tx: TransactionClient, sources: Source[]): Promise<Directory> {
  const entries: Directory = new Map();
  const where = { deletedAt: null };
  const select = { id: true, fullName: true, documentNumber: true, additionalRg: true };
  for (const row of await tx.student.findMany({ where, select }))
    entries.set(row.id, {
      name: row.fullName,
      kind: "ALUNO",
      documents: [row.documentNumber, row.additionalRg],
    });
  for (const row of await tx.guardian.findMany({
    where: { ...where, students: { some: where } },
    select,
  }))
    entries.set(row.id, {
      name: row.fullName,
      kind: "RESPONSAVEL",
      documents: [row.documentNumber, row.additionalRg],
    });
  for (const row of await tx.class.findMany({ where, select: { id: true, internalCode: true } }))
    entries.set(row.id, { name: row.internalCode, kind: "TURMA" });
  if (sources.some((source) => source.columns.professor)) {
    const teachers = await tx.user.findMany({
      where: { ...where, OR: [{ role: "TEACHER" }, { teacherProfile: { is: where } }] },
      select: { id: true, name: true },
    });
    for (const row of teachers) entries.set(row.id, { name: row.name, kind: "PROFESSOR" });
  }
  if (sources.some((source) => source.columns.pagador)) {
    const payers = await tx.payer.findMany({
      where,
      select: { id: true, name: true, taxId: true, documentNumber: true, additionalRg: true },
    });
    for (const row of payers)
      entries.set(row.id, {
        name: row.name,
        kind: "PAGADOR",
        documents: [row.taxId, row.documentNumber, row.additionalRg],
      });
  }
  return entries;
}

export class Aliases implements References {
  readonly stages = new Map<string, string>();
  readonly names = new Map<string, string>();
  constructor(
    readonly ids: Map<string, string>,
    readonly entries: Directory,
  ) {
    for (const [id, token] of ids) {
      const entry = entries.get(id);
      if (entry) this.names.set(token, entry.name);
    }
  }
  token(id: string): string {
    const entry = this.entries.get(id);
    const value =
      this.ids.get(id) ?? (entry?.kind ?? "REF") + "_" + String(this.ids.size + 1).padStart(3, "0");
    this.ids.set(id, value);
    if (entry) this.names.set(value, entry.name);
    return value;
  }
  personRef(value: string): string | undefined {
    const token = value.toUpperCase();
    return this.names.has(token) ? token : undefined;
  }
  matchesName(
    value: Parameters<References["matchesName"]>[0],
    term: string,
    prefix: boolean,
  ): boolean {
    const name = this.names.get(String(value));
    if (!name) return false;
    if (this.personRef(term)) return value === this.personRef(term);
    return prefix
      ? normalize(name).startsWith(normalize(term))
      : normalize(name).includes(normalize(term));
  }
  mask(text: string): string {
    const options = new Map<string, Set<string>>();
    for (const [id, entry] of this.entries) {
      const terms = [entry.name, ...(entry.documents ?? [])];
      const [first, ...rest] = entry.name.match(/[\p{L}\p{M}]+/gu) ?? [];
      if (first && entry.kind !== "TURMA") {
        terms.push(first, ...rest.map((last) => first + " " + last));
      }
      for (const term of terms) {
        if (!term) continue;
        const key = compact(term);
        if (!key) continue;
        const ids = options.get(key) ?? new Set<string>();
        ids.add(id);
        options.set(key, ids);
      }
    }
    const clean = text.replaceAll(/\S+@\S+/gu, hidden);
    return redactContacts(substitute(clean, options, (ids) => this.choice(ids)));
  }
  private choice(ids: Set<string>): string {
    const tokens = [...ids].map((id) => this.token(id));
    return tokens.length === 1 ? tokens.join("") : "[Escolha entre " + tokens.join(", ") + "]";
  }
  deliver(text: string): Revealed {
    const missing = new Set<string>();
    const translated = text.replaceAll(/\b[A-Z]+_\d+\b/giu, (value) => {
      const name = this.names.get(value.toUpperCase());
      if (name) return name;
      missing.add(value);
      return "";
    });
    return { text: missing.size ? "" : translated, unknown: [...missing] };
  }
}

const hidden = "[contato não localizado]";
function compact(value: string): string {
  return normalize(value).replaceAll(/[^\p{L}\p{N}]/gu, "");
}

function substitute(
  text: string,
  options: Map<string, Set<string>>,
  choice: (ids: Set<string>) => string,
): string {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
  let output = "",
    cursor = 0;
  const longest = Math.max(0, ...Array.from(options.keys(), (key) => key.length));
  for (const [i, word] of words.entries()) {
    if (word.index < cursor) continue;
    let key = "",
      end = word.index,
      found: Set<string> | undefined;
    for (let j = i; j < words.length; j++) {
      const next = words[j];
      if (!next) break;
      key += compact(next[0]);
      if (key.length > longest) break;
      const ids = options.get(key);
      if (ids) {
        found = ids;
        end = next.index + next[0].length;
      }
    }
    if (found) {
      output += text.slice(cursor, word.index) + choice(found);
      cursor = end;
    }
  }
  return output + text.slice(cursor);
}
function redactContacts(text: string): string {
  // Keep dates, currency and existing references separate from adjacent phone numbers.
  const values: string[] = [];
  return text
    .replaceAll(/[\uE000\uE001]/gu, " ")
    .replaceAll(
      /(?<![\d./-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}\1(?:\d{4}|\d{2})|R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|[a-z]+_\d+|r\d+)(?!\d|[./-]\d)/giu,
      (value) => "\uE000" + String(values.push(value) - 1) + "\uE001",
    )
    .replaceAll(/(?:\+?\s*)?\(?(?:\d[\s()./-]*){6,}\d/gu, (match) =>
      match.trimStart() === match ? hidden : " " + hidden,
    )
    .replaceAll(/\uE000(\d+)\uE001/gu, (_, i: string) => values[Number(i)] ?? "");
}
