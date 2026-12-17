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
      for (const name of [entry.name, ...(entry.documents ?? [])]) {
        if (!name?.trim()) continue;
        const key = normalize(name);
        const ids = options.get(key) ?? new Set<string>();
        ids.add(id);
        options.set(key, ids);
      }
    }
    const words = [...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)];
    let output = "";
    let cursor = 0;
    const lengths = [...new Set([...options.keys()].map((key) => key.length))].sort(
      (a, b) => b - a,
    );
    const folded = text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();
    for (const word of words) {
      const start = word.index;
      if (start < cursor) continue;
      for (const size of lengths) {
        const end = start + size;
        const ids = options.get(folded.slice(start, end));
        if (!ids || end > text.length || /[\p{L}\p{N}_]/u.test(text[end] ?? "")) continue;
        output += text.slice(cursor, start) + this.choice(ids);
        cursor = end;
        break;
      }
    }
    return output + text.slice(cursor);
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
