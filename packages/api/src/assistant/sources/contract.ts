import type { Capability } from "@lazuli/auth/capabilities";
import type { TransactionClient } from "@lazuli/db";
import type { StaffUser } from "../../trpc/context.js";

import type { Cell, Row } from "../result.js";
type Access = {
  read: readonly Capability[];
  filter: readonly Capability[];
  group: readonly Capability[];
};
const inherited: Access = { read: [], filter: [], group: [] };
export type Column = {
  access: Access;
  type: "number" | "text" | "date" | "boolean";
  unit:
    | "day"
    | "weekday"
    | "month"
    | "label"
    | "reference"
    | "years"
    | "people"
    | "seats"
    | "flag"
    | "reais"
    | "days"
    | "ordinal";
  filter: "equal" | "person" | "stage" | "weekday" | "label";
};
export const day = { access: inherited, type: "date", unit: "day", filter: "equal" } as const;
export const month = { access: inherited, type: "text", unit: "month", filter: "equal" } as const;
export const label = { access: inherited, type: "text", unit: "label", filter: "label" } as const;
export const stage = { ...label, filter: "stage" } as const;
export const weekdays = { ...label, unit: "weekday", filter: "weekday" } as const;
export function isReference(value: Cell | undefined): boolean {
  return typeof value === "string" && /^[A-Z]+_\d+$/u.test(value);
}
export const reference = {
  access: inherited,
  type: "text",
  unit: "reference",
  filter: "equal",
} as const;
export const person = { ...reference, filter: "person" } as const;
const performance = ["teacher-performance"] as const;
export const teacher = {
  ...person,
  access: { read: [], filter: performance, group: performance },
} as const;
export const flag = { access: inherited, type: "boolean", unit: "flag", filter: "equal" } as const;
export function quantity(
  unit: "years" | "people" | "seats" | "reais" | "days" | "ordinal",
): Column {
  return { access: inherited, type: "number", unit, filter: "equal" };
}

export type References = {
  /** Stable per conversation. Catalog IDs use distinct REF_<ordinal> tokens across reads. */
  token(id: string): string;
  personRef(value: string): string | undefined | null;
  matchesName(value: Cell, term: string, prefix: boolean): boolean;
  stages: ReadonlyMap<string, string>;
};
export type ReadContext = {
  stageCodes: Set<string>;
  tx: TransactionClient;
  columns: ReadonlySet<string>;
  actor: Pick<StaffUser, "id" | "role" | "client">;
  now: Date;
  from: string | undefined;
  to: string | undefined;
  references: References;
};
export type Source = {
  key: string;
  meaning: string;
  example: string;
  date: { column: string; basis: "snapshot" | "event"; meaning: string };
  paths: readonly string[];
  capabilities: readonly Capability[];
  columns: Record<string, Column>;
  query(context: ReadContext): Promise<Row[]>;
};

export class SourceError extends Error {}
export const limit = 5000;
export const dateLength = 10;
const monthLength = 7;
export function dateFields(date: string | null): { data: string | null; mes: string | null } {
  return { data: date, mes: date?.slice(0, monthLength) ?? null };
}

export const weekdayLabels = [
  "domingo",
  "segunda",
  "terça",
  "quarta",
  "quinta",
  "sexta",
  "sábado",
] as const;
export function normalize(text: string): string {
  return text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase().trim();
}
