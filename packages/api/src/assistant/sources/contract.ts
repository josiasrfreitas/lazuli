import type { ToolCode } from "../codes.js";
import { Weekday } from "@lazuli/db/prisma";
import type { Capability } from "@lazuli/auth/capabilities";
import type { TransactionClient } from "@lazuli/db";
import type { StaffUser } from "../../trpc/context.js";

import type { Cell, Row } from "../result.js";
export const personKinds = [
  "ALUNO",
  "RESPONSAVEL",
  "PROFESSOR",
  "PAGADOR",
  "INTERESSADO",
  "COLABORADOR",
] as const;
export type PersonKind = (typeof personKinds)[number];
export type SourcePerson = {
  id: string;
  name: string;
  kind: PersonKind;
  related?: Set<string>;
  maskOnly?: boolean;
  scope?: string;
  formerNames?: string[];
};

type Access = {
  read: readonly Capability[];
  filter: readonly Capability[];
  group: readonly Capability[];
};
const inherited: Access = { read: [], filter: [], group: [] };
type Category =
  | { acceptedValues: readonly string[]; valueLabels: Readonly<Record<string, string>> }
  | { acceptedValues?: never; valueLabels?: never };
type Template = Category & {
  visibleValues?: (actor: ReadContext["actor"]) => readonly string[];
  classReference?: true;
  people?: (tx: TransactionClient) => Promise<SourcePerson[]>;
  personKind?: PersonKind;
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
    | "hours"
    | "minutes"
    | "count"
    | "points"
    | "ordinal";
  filter: "equal" | "document" | "person" | "stage" | "weekday" | "label";
};
export type Column = Template & { label: string };
export function field(name: string, template: Template): Column {
  return { ...template, label: name };
}
export const day = { access: inherited, type: "date", unit: "day", filter: "equal" } as const;
export const month = { access: inherited, type: "text", unit: "month", filter: "equal" } as const;
export const label = { access: inherited, type: "text", unit: "label", filter: "label" } as const;
export const stage = { ...label, filter: "stage" } as const;
export function category<const Value extends string>(
  acceptedValues: readonly Value[],
  valueLabels: Record<NoInfer<Value>, string>,
): Template {
  return { ...label, acceptedValues, valueLabels };
}
export function isReference(value: Cell | undefined): boolean {
  return typeof value === "string" && /^[A-Z]+_\d+$/u.test(value);
}
export const reference = {
  access: inherited,
  type: "text",
  unit: "reference",
  filter: "equal",
} as const;
export const classReference = { ...reference, classReference: true } as const;
export const documentReference = { ...reference, filter: "document" } as const;
export const person = { ...reference, filter: "person" } as const;
const performance = ["teacher-performance"] as const;
export const teacher = {
  ...person,
  access: { read: [], filter: performance, group: performance },
} as const;
export const flag = { access: inherited, type: "boolean", unit: "flag", filter: "equal" } as const;
export function quantity(
  unit:
    | "hours"
    | "minutes"
    | "count"
    | "points"
    | "years"
    | "people"
    | "seats"
    | "reais"
    | "days"
    | "ordinal",
): Template {
  return { access: inherited, type: "number", unit, filter: "equal" };
}

const markers = [
  ...personKinds,
  "DOCUMENTO",
  "TURMA",
  "REF",
  "BUSCA",
  "PESSOA_AMBIGUA",
  "PESSOA_NAO_LOCALIZADA",
];
export const aliasPattern = new RegExp("(?:" + markers.join("|") + ")_[0-9]+", "iu");
export type References = {
  containsName?: (code: string) => boolean;
  /** Stable per conversation. Catalog IDs use distinct REF_<ordinal> tokens across reads. */
  token(id: string, column?: string): string;
  document(id: string): string | null;
  personIds(token: string): readonly string[];
  equivalentPerson?(token: string, role: string): string | undefined;
  personRef(value: string): string | undefined | null;
  matchesName(value: Cell, term: string, prefix: boolean): boolean;
  /** Local exact lookup only. Never expose free-form titles in results or suggestions. */
  stages: Map<string, string>;
};
export type ReadContext = {
  /** Exact authorized ids by source column; final row selection still applies. */
  personIds?: ReadonlyMap<string, readonly string[]>;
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
  subject: string;
  meaning: string;
  teacherMeaning?: string;
  example: string;
  date: { column: string; basis: "snapshot" | "event"; meaning: string };
  paths: readonly string[];
  capabilities: readonly Capability[];
  columns: Record<string, Column>;
  query(context: ReadContext): Promise<Row[]>;
};

export class SourceError extends Error {
  constructor(
    message: string,
    /** What a log may keep of it: the message names columns, people and values. */
    readonly code: ToolCode = "read_refused",
  ) {
    super(message);
  }
}
export { ASSISTANT_EVERY_ROW as limit } from "@lazuli/validators";
export function tooManyRows(): SourceError {
  return new SourceError(
    "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
    "read_too_many_rows",
  );
}
export const dateLength = 10;
const monthLength = 7;
export function dateFields(date: string | null): { data: string | null; mes: string | null } {
  return { data: date, mes: date?.slice(0, monthLength) ?? null };
}

export const weekdayNames = {
  SUNDAY: "domingo",
  MONDAY: "segunda",
  TUESDAY: "terça",
  WEDNESDAY: "quarta",
  THURSDAY: "quinta",
  FRIDAY: "sexta",
  SATURDAY: "sábado",
} as const satisfies Record<Weekday, string>;
export const weekdayLabels = Object.values(Weekday).map((day) => weekdayNames[day]);
export const weekdayDisplay = Object.fromEntries(weekdayLabels.map((day) => [day, day])) as Record<
  (typeof weekdayLabels)[number],
  string
>;
export const weekdays = {
  ...label,
  unit: "weekday",
  filter: "weekday",
  acceptedValues: weekdayLabels,
  valueLabels: weekdayDisplay,
} as const;
export function normalize(text: string): string {
  return text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase().trim();
}
