import copyPt from "../../i18n/pt";
import {
  studentPendingFilterSchema,
  type StudentPendingKind,
  type StudentPendingMatch,
} from "@lazuli/validators";

/**
 * Column composition for the students table while the "Pendência" filter is
 * active. Pure and synchronous: the layout depends only on the selected kinds
 * and the match mode, never on the rows, so the header and the loading skeleton
 * switch to the new columns before the data arrives.
 *
 * - no pending: the regular listing;
 * - one pending: the kind's dedicated layout;
 * - two pendings: a named layout for pairs with an operational meaning, else the
 *   rule (union of the primary extras; a base column is hidden in "any" only when
 *   both kinds hide it, in "all" when either does). "any" adds a "Pendências" column;
 * - three or more: the base columns plus "Pendências" chips.
 */

export const BASE_COLUMNS = [
  "student",
  "class",
  "teacher",
  "score",
  "attendance",
  "finance",
] as const;
export type BaseColumnId = (typeof BASE_COLUMNS)[number];

export const EXTRA_COLUMNS = [
  "registered",
  "classWaiting",
  "contractWaiting",
  "documents",
  "healthStatus",
  "occurrences",
  "occurrenceOldest",
  "appointments",
  "appointmentOldest",
  "semesterPlan",
  "semesterEntry",
  "nextClassSemester",
  "nextClassWaiting",
  "placement",
  "allocationSince",
  "allocationReason",
  "materials",
  "renewalEnd",
  "overdueBalance",
  "overdueDays",
  "overdueInstallments",
  "onboardingWaiting",
  "onboardingMissing",
  "pendings",
] as const;
export type ExtraColumnId = (typeof EXTRA_COLUMNS)[number];
export type ColumnId = BaseColumnId | ExtraColumnId;

/** Width roles map to static classes in the table so Tailwind can see them. */
export type ColumnWidth =
  | "student"
  | "class"
  | "teacher"
  | "score"
  | "wide"
  | "standard"
  | "narrow";

export type ColumnSpec = {
  id: ColumnId;
  label: string;
  width: ColumnWidth;
  numeric: boolean;
  centered?: boolean;
};

export type PendingLayoutName = "default" | "single" | "pair" | "generic" | PairName;
type PairName = "onboarding" | "renewalRisk" | "pedagogicalFollowUp";

export type PendingLayout = {
  name: PendingLayoutName;
  /** Changes whenever the visible columns change; used to detect stale rows. */
  key: string;
  columns: ColumnSpec[];
};

const COLUMN_SPECS: Record<ColumnId, Omit<ColumnSpec, "id">> = {
  student: { label: copyPt.student, width: "student", numeric: false },
  class: { label: copyPt.class, width: "class", numeric: false },
  teacher: { label: copyPt.teacher, width: "teacher", numeric: false },
  score: { label: "Score", width: "score", numeric: true },
  attendance: { label: copyPt.attendance, width: "narrow", numeric: true, centered: true },
  finance: { label: copyPt.finance, width: "narrow", numeric: true },
  registered: { label: copyPt.registration, width: "standard", numeric: false },
  classWaiting: { label: copyPt.awaitingClass, width: "standard", numeric: false },
  contractWaiting: { label: copyPt.noContract, width: "standard", numeric: false },
  documents: { label: copyPt.missingAttachments, width: "wide", numeric: false },
  healthStatus: { label: copyPt.scoreAlert, width: "wide", numeric: false },
  occurrences: { label: copyPt.incidents, width: "standard", numeric: false },
  occurrenceOldest: { label: copyPt.olderFeminine, width: "standard", numeric: false },
  appointments: { label: copyPt.services, width: "standard", numeric: false },
  appointmentOldest: { label: copyPt.older, width: "standard", numeric: false },
  semesterPlan: { label: copyPt.proposedClass, width: "wide", numeric: false },
  semesterEntry: { label: copyPt.entry, width: "standard", numeric: false },
  nextClassSemester: { label: copyPt.semester, width: "wide", numeric: false },
  nextClassWaiting: { label: copyPt.indicated, width: "standard", numeric: false },
  placement: { label: copyPt.placementTest, width: "wide", numeric: false },
  allocationSince: { label: copyPt.waiting, width: "standard", numeric: false },
  allocationReason: { label: copyPt.reason, width: "wide", numeric: false },
  materials: { label: copyPt.nextBook, width: "wide", numeric: false },
  renewalEnd: { label: copyPt.end2, width: "standard", numeric: false },
  overdueBalance: { label: copyPt.delayed, width: "standard", numeric: true },
  overdueDays: { label: copyPt.delay, width: "standard", numeric: true },
  overdueInstallments: { label: copyPt.installments, width: "standard", numeric: true },
  onboardingWaiting: { label: copyPt.waiting, width: "standard", numeric: false },
  onboardingMissing: { label: copyPt.toBeDecided, width: "standard", numeric: false },
  pendings: { label: copyPt.pendingItems, width: "standard", numeric: false },
};

type KindColumns = {
  /** Columns of the dedicated single-kind layout. */
  extras: ExtraColumnId[];
  /** The subset kept when the kind is combined with another one. */
  primary: ExtraColumnId[];
  /** Base columns that do not help with this pending. */
  hides: BaseColumnId[];
  /** Base columns its own facts supersede in every composition (overdue → finance). */
  replaces?: BaseColumnId[];
};

const NON_ACADEMIC: BaseColumnId[] = ["teacher", "score", "attendance", "finance"];

export const KIND_COLUMNS: Record<StudentPendingKind, KindColumns> = {
  class: {
    extras: ["registered", "classWaiting"],
    primary: ["classWaiting"],
    hides: ["class", "teacher", "attendance"],
  },
  contract: {
    extras: ["registered", "contractWaiting"],
    primary: ["contractWaiting"],
    hides: ["teacher", "attendance", "finance"],
  },
  documents: { extras: ["documents"], primary: ["documents"], hides: NON_ACADEMIC },
  health: { extras: ["healthStatus"], primary: ["healthStatus"], hides: ["finance"] },
  occurrences: {
    extras: ["occurrences", "occurrenceOldest"],
    primary: ["occurrences"],
    hides: ["attendance", "finance"],
  },
  appointments: {
    extras: ["appointments", "appointmentOldest"],
    primary: ["appointmentOldest"],
    hides: ["attendance", "finance"],
  },
  semester: {
    extras: ["semesterPlan", "semesterEntry"],
    primary: ["semesterEntry"],
    hides: NON_ACADEMIC,
  },
  nextClass: {
    extras: ["nextClassSemester", "nextClassWaiting"],
    primary: ["nextClassWaiting"],
    hides: NON_ACADEMIC,
  },
  placement: { extras: ["placement"], primary: ["placement"], hides: NON_ACADEMIC },
  allocation: {
    extras: ["allocationSince", "allocationReason"],
    primary: ["allocationSince"],
    hides: ["class", "teacher", "score", "attendance"],
  },
  materials: { extras: ["materials"], primary: ["materials"], hides: ["score", "attendance"] },
  renewals: { extras: ["renewalEnd"], primary: ["renewalEnd"], hides: ["teacher"] },
  overdue: {
    extras: ["overdueBalance", "overdueDays", "overdueInstallments"],
    primary: ["overdueBalance", "overdueDays"],
    hides: ["teacher", "finance"],
    replaces: ["finance"],
  },
};

type PairLayout = {
  name: PairName;
  kinds: readonly [StudentPendingKind, StudentPendingKind];
  columns: ColumnId[];
  /** Whether "any" still needs the "Pendências" column (the pair may already show it). */
  indicator: boolean;
};

/** Pairs whose combination answers one operational question. */
export const PAIR_LAYOUTS: readonly PairLayout[] = [
  {
    name: "onboarding",
    kinds: ["class", "contract"],
    columns: ["student", "registered", "onboardingWaiting", "onboardingMissing"],
    indicator: false,
  },
  {
    name: "renewalRisk",
    kinds: ["overdue", "renewals"],
    columns: ["student", "class", "renewalEnd", "overdueBalance", "overdueDays", "score"],
    indicator: true,
  },
  {
    name: "pedagogicalFollowUp",
    kinds: ["health", "occurrences"],
    columns: ["student", "class", "teacher", "score", "healthStatus", "occurrences"],
    indicator: true,
  },
];

function specs(ids: readonly ColumnId[]): ColumnSpec[] {
  return ids.map((id) => ({ id, ...COLUMN_SPECS[id] }));
}

function layout(name: PendingLayoutName, ids: readonly ColumnId[]): PendingLayout {
  return { name, key: `${name}:${ids.join(",")}`, columns: specs(ids) };
}

/** Student, context, the pendings' own facts, the remaining base facts, then "Pendências". */
function compose(input: {
  hidden: ReadonlySet<BaseColumnId>;
  extras: readonly ExtraColumnId[];
}): ColumnId[] {
  const kept = BASE_COLUMNS.filter((id) => !input.hidden.has(id));
  const context = kept.filter((id) => id === "class" || id === "teacher");
  const facts = kept.filter((id) => id !== "student" && id !== "class" && id !== "teacher");
  const own = [...new Set(input.extras)].filter((id) => id !== "pendings");
  const indicator: ExtraColumnId[] = input.extras.includes("pendings") ? ["pendings"] : [];
  return ["student", ...context, ...own, ...facts, ...indicator];
}

function pairLayout(
  kinds: readonly StudentPendingKind[],
  match: StudentPendingMatch,
): PendingLayout {
  const special = PAIR_LAYOUTS.find((pair) => pair.kinds.every((kind) => kinds.includes(kind)));
  const indicator: ExtraColumnId[] = match === "any" ? ["pendings"] : [];
  if (special) {
    return layout(special.name, [...special.columns, ...(special.indicator ? indicator : [])]);
  }
  const [first, second] = kinds.map((kind) => KIND_COLUMNS[kind]);
  const hidden = new Set(
    BASE_COLUMNS.filter((id) => {
      const byFirst = first?.hides.includes(id) ?? false;
      const bySecond = second?.hides.includes(id) ?? false;
      const replaced = [first, second].some((kind) => kind?.replaces?.includes(id) ?? false);
      return replaced || (match === "all" ? byFirst || bySecond : byFirst && bySecond);
    }),
  );
  const extras = [...(first?.primary ?? []), ...(second?.primary ?? []), ...indicator];
  return layout("pair", compose({ hidden, extras }));
}

export const DEFAULT_LAYOUT: PendingLayout = layout("default", BASE_COLUMNS);

/** Pendings about a student's contracts and receivables: refused without that capability. */
export const FINANCE_PENDING_KINDS: readonly StudentPendingKind[] = [
  "materials",
  "renewals",
  "overdue",
];

/** The pendings a profile may filter by, in canonical order. */
export function studentPendingKindsFor(finance: boolean): StudentPendingKind[] {
  return studentPendingFilterSchema.options.filter(
    (kind) => finance || !FINANCE_PENDING_KINDS.includes(kind),
  );
}

/**
 * The layout for a profile without contracts and receivables: the finance fact is withheld for
 * every row, so its column is left out and the others take the room.
 */
export function withoutFinanceColumn(input: PendingLayout): PendingLayout {
  const columns = input.columns.filter((column) => column.id !== "finance");
  if (columns.length === input.columns.length) return input;
  return { ...input, key: `${input.key}:no-finance`, columns };
}

export function pendingLayout(
  selected: readonly StudentPendingKind[],
  match: StudentPendingMatch,
): PendingLayout {
  // Canonical order, so the columns do not depend on the order of selection.
  const kinds = studentPendingFilterSchema.options.filter((kind) => selected.includes(kind));
  const [only] = kinds;
  if (only === undefined) return DEFAULT_LAYOUT;
  if (kinds.length === 1) {
    const columns = KIND_COLUMNS[only];
    return layout("single", compose({ hidden: new Set(columns.hides), extras: columns.extras }));
  }
  if (kinds.length === 2) return pairLayout(kinds, match);
  const generic = layout("generic", [...BASE_COLUMNS, "pendings"]);
  // With three or more kinds the chips are the only pending facts, so they get more room.
  return {
    ...generic,
    columns: generic.columns.map((column) =>
      column.id === "pendings" ? { ...column, width: "wide" } : column,
    ),
  };
}
