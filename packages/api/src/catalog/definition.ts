import type { Capability } from "@lazuli/auth/capabilities";

import type { TABLE_EXPORT_CAPABILITIES } from "../reports/artifact-access.js";

import type { CatalogReads } from "./reads.js";

/*
 * What a catalog item declares. The catalog is the only surface of the chat (and of a future
 * command-line client): an item is one read the model may choose, described in Brazilian
 * Portuguese, gated by capabilities, with typed output columns. See ADR 0030.
 *
 * Conventions for values in rows: `number` and `money` are plain numbers (money in reais, two
 * decimals), `percent` is 0–100, `date` is an ISO string (`YYYY-MM-DD` or `YYYY-MM` for a month),
 * `category` and `text` are strings. A missing value is `null`.
 */

export const COLUMN_TYPES = ["number", "money", "percent", "date", "category", "text"] as const;
export type MeasureUnit = "money" | "people" | "lessons" | "ratio" | "count";
export type ColumnType = (typeof COLUMN_TYPES)[number];

export type CellValue = string | number | null;
export type Row = Readonly<Record<string, CellValue>>;

/** A value as it arrives from the model or the browser: JSON, never trusted. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ColumnDeclaration = {
  /** Portuguese label shown in the interface and to the model. */
  label: string;
  /**
   * The column names a student, guardian or staff member. Its values never reach the model: the
   * model receives only column metadata for a result holding it.
   */
  identifiesPerson?: true;
  /** Extra capabilities to see this column; a caller lacking one gets the result without it. */
  requires?: readonly Capability[];
} &
  // Controlled categories include approved school configuration labels. Personal text stays local.
  (
    | { type: "category"; source: "controlled" | "free-text" }
    | { type: Exclude<ColumnType, "category"> }
  );

/** A dimension also gates grouping: asking to group by it without `requires` is `denied`. */
export type DimensionDeclaration = ColumnDeclaration;

/**
 * A column computed by the catalog from measures of the same result, after sorting:
 * - `ratio`: 100 × numerator ÷ denominator, a percent (`null` when the denominator is 0);
 * - `share`: 100 × the row's value ÷ the column total, a percent;
 * - `change`: the row's value minus the previous row's (`null` on the first row).
 * It is withheld whenever one of its source columns is withheld.
 */
export type DerivedColumnDeclaration = Omit<ColumnDeclaration, "type" | "identifiesPerson"> & {
  humanDescription: string;
  derive:
    | { kind: "ratio"; numerator: string; denominator: string }
    | { kind: "share"; of: string }
    | { kind: "change"; of: string };
};

export type FilterDeclaration = {
  identifiesPerson?: true;
  label: string;
  /** Accepted values; absent means free text (up to 100 characters). */
  values?: readonly [string, ...string[]];
  /** Extra capabilities to use this filter; using it without them is `denied`. */
  requires?: readonly Capability[];
};

/**
 * - `months`: `{ from: "YYYY-MM", to: "YYYY-MM" }`, by default January of the current year to the
 *   current month (America/Sao_Paulo).
 * - `semester`: `{ semester: "<name>" }`, by default the current semester.
 * - `none`: the item takes no period.
 */
export type PeriodKind = "months" | "semester" | "none";

export type RequestedPeriod =
  | { kind: "months"; from: string; to: string }
  | { kind: "semester"; semester: string | null }
  | { kind: "none" };

/** The period an item actually read, returned with every `ok` result. */
export type AppliedPeriod =
  | { kind: "months"; from: string; to: string }
  | { kind: "semester"; name: string; start: string; end: string }
  | { kind: "none" };

/** What `run` receives, already validated and authorized. */
export type ItemRequest = {
  period: RequestedPeriod;
  /** Dimensions to group by, in order; empty means one row per record (all dimensions). */
  groupBy: readonly string[];
  filters: Readonly<Record<string, string>>;
  /** Today in America/Sao_Paulo, `YYYY-MM-DD`. */
  today: string;
};

export type ItemOutput = { rows: readonly Row[]; period: AppliedPeriod };

/**
 * Whether the item's numbers can be trusted, enforced rather than documented:
 * - `mirrors`: the rows are what an existing, trusted read returns (`read` names it, a path of the
 *   catalog's read router), unrounded and unrecomputed. A parity test in
 *   `test/support/catalog-parity.ts` must assert it on real data; a unit test fails without one.
 * - `new-validated`: a number the application did not show before, validated by the owner.
 * - `new-pending`: not validated. When `read` is set, mirrors that procedure and requires parity. Listed and runnable through the web application by
 *   SYSTEM_ADMIN only, so the owner can inspect it; never offered to nor runnable by the chat
 *   unless the server setting `CATALOG_CHAT_PENDING_ITEMS=on` says so. With `appOnly`, even
 *   this opt-in cannot publish the item before validation.
 * Trusted today (owner, 13/12/2026): the existing pedagogical analytics and the existing finance
 * analytics. The new expense analytics await validation.
 */
export type Provenance =
  | { kind: "mirrors"; read: string }
  | { kind: "new-validated"; validatedBy: string; validatedOn: string }
  // A pending mirror retains its source and parity requirement under the existing pending gate.
  | { kind: "new-pending"; read?: string; appOnly?: true };

/**
 * One read of the catalog. `run` reaches data only through `reads`, the existing read procedures
 * called as the person, query-only, so the procedures' own gates run again under the catalog's.
 * It never receives a database handle. It returns one row per group (or per record when
 * `groupBy` is empty) holding the requested dimensions and every measure; the catalog projects,
 * withholds, derives, sorts, limits and shapes.
 */
export type CatalogItem = {
  /** Stable key, snake_case Portuguese, never renamed once published. */
  key: string;
  title: string;
  /** One line written for a language model choosing among items. */
  description: string;
  provenance: Provenance;
  /** Capabilities the item requires as a whole; empty means every administrative profile. */
  requires: readonly Capability[];
  period: PeriodKind;
  dimensions: Readonly<Record<string, DimensionDeclaration>>;
  /** Dimensions grouped when the call names none, and how many a call may name. */
  groupBy: { default: readonly string[]; min: number; max: number };
  filters: Readonly<Record<string, FilterDeclaration>>;
  /** Reviewed exception for whole-school totals, grouped only by calendar month. */
  population?: "school";
  /** A single aggregate without grouping dimensions. */
  scalar?: true;
  measures: Readonly<
    Record<string, ColumnDeclaration & { humanDescription: string; additive?: true }>
  >;
  derived?: Readonly<Record<string, DerivedColumnDeclaration>>;
  /**
   * What exporting a spreadsheet of this item requires on top of viewing it (see `export.ts`).
   * `listing` names the table-export listing the same data comes from: its rule in
   * `TABLE_EXPORT_CAPABILITIES` is then required too, so an export is never weaker than the
   * existing listing export. Write `{}` when exporting needs nothing beyond viewing.
   */
  export: { requires?: readonly Capability[]; listing?: keyof typeof TABLE_EXPORT_CAPABILITIES };
  run: (request: ItemRequest, reads: CatalogReads) => Promise<ItemOutput>;
};

/** Thrown by `run` when the request cannot be served; the caller receives `invalid`. */
export class CatalogInputError extends Error {}

/** Only the reviewed time dimension may split a school total. New dimensions need review. */
function validateSchoolPopulation(item: CatalogItem): void {
  const timeOnly = Object.entries(item.dimensions).every(
    ([name, column]) => name === "mes" && column.type === "date" && !column.identifiesPerson,
  );
  const numericTotals = Object.values(item.measures).every(
    (column) => !column.identifiesPerson && ["number", "money", "percent"].includes(column.type),
  );
  if (!timeOnly || !numericTotals || Object.keys(item.filters).length > 0)
    throw new Error(
      `${item.key}: school totals require only calendar months, numeric measures and no filters`,
    );
}

/** Validate declarations when registering items, before any request. */
export function defineCatalogItem(item: CatalogItem): CatalogItem {
  if (item.scalar && Object.keys(item.dimensions).length > 0)
    throw new Error("A scalar cannot have dimensions");
  if (item.population === "school") validateSchoolPopulation(item);
  return item;
}

export async function catalogSemester(
  request: ItemRequest,
  reads: CatalogReads,
): Promise<{ periodId: string; period: AppliedPeriod }> {
  const { periods } = await reads.dashboard.pedagogicalPeriods();
  const wanted = request.period.kind === "semester" ? request.period.semester : null;
  const semester =
    wanted === null ? periods[0] : periods.find((candidate) => candidate.period === wanted);
  if (semester === undefined)
    throw new CatalogInputError(
      periods.length === 0
        ? "não há semestre iniciado"
        : `semestre "${wanted}" não existe; semestres: ${periods.map((candidate) => candidate.period).join(", ")}`,
    );

  return {
    periodId: semester.id,
    period: { kind: "semester", name: semester.period, start: semester.start, end: semester.end },
  };
}

export function catalogYear(request: ItemRequest): number {
  const year = request.filters.ano ?? request.today.split("-")[0]!;
  if (!/^(?:20\d{2}|2100)$/u.test(year))
    throw new CatalogInputError("Informe um ano de 2000 a 2100.");
  return Number(year);
}
