import type { inferProcedureOutput, inferProcedureInput } from "@trpc/server";
import type { Capability } from "@lazuli/auth/capabilities";
import type { schoolQueries } from "./reads.js";

type Queries = typeof schoolQueries;
export type Path = keyof Queries;
export type Output<K extends Path> = inferProcedureOutput<Queries[K]>;
export type Input<K extends Path> = inferProcedureInput<Queries[K]>;
type Person = "ALUNO" | "PAGADOR" | "PROFESSOR" | "INTERESSADO";
type Reference = "turma" | "semestre" | "aula" | "parcela" | "contrato";
type Field = {
  type: "number" | "date" | "boolean" | "text";
  kind?: "category" | "class" | "private" | "time" | "reference";
  person?: Person;
  idColumn?: string;
  reference?: Reference;
  unit?: string;
};
type Column = Field & { name: string };
export type SchoolTable = {
  name: string;
  columns: Column[];
  rows: Record<string, string | number | boolean | null>[];
};
type Fields = Record<string, Field>;
type Row<F extends Fields> = {
  [K in keyof F]:
    | (F[K]["type"] extends "number" ? number : F[K]["type"] extends "boolean" ? boolean : string)
    | null;
};
export type TableDefinition<K extends Path> = {
  name: string;
  description: string;
  columns: Column[];
  rows: (output: Output<K>, input: Input<K>) => SchoolTable["rows"];
};
export type Source<K extends Path> = {
  path: K;
  inputs: (keyof Input<K> & string)[];
  usualRows: number;
  requires?: Capability;
  tables: TableDefinition<K>[];
};

export function source<K extends Path>(
  path: K,
  inputs: Source<K>["inputs"],
  usualRows: number,
  requires?: Capability,
) {
  function table<const F extends Fields>(
    name: string,
    description: string,
    fields: F,
    rows: (output: Output<K>, input: Input<K>) => Row<F>[],
  ): TableDefinition<K> {
    return {
      name,
      description,
      columns: Object.entries(fields).map(([key, field]) => ({ name: key, ...field })),
      rows,
    };
  }
  return (define: (make: typeof table) => TableDefinition<K>[]): Source<K> => ({
    path,
    inputs,
    usualRows,
    ...(requires ? { requires } : {}),
    tables: define(table),
  });
}

export const category = { type: "text", kind: "category" } as const;
export const numeric = { type: "number" } as const;
export const day = { type: "date" } as const;
export const time = { type: "text", kind: "time" } as const;
export const classCode = { type: "text", kind: "class", idColumn: "turma_id" } as const;
export function reference(reference: Reference): Field {
  return { type: "text", kind: "reference", reference };
}
export function person(person: Person, idColumn?: string): Field {
  return { type: "text", person, ...(idColumn ? { idColumn } : {}) };
}
const DATE_LENGTH = 10;
export function date(value: Date): string {
  return value.toISOString().slice(0, DATE_LENGTH);
}
const HOUR_START = 11,
  HOUR_END = 16;
export function clock(value: Date): string {
  return value.toISOString().slice(HOUR_START, HOUR_END);
}
