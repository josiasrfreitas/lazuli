import copyPt from "../../i18n/pt";
import {
  FINANCE_OVERDUE_PAYERS_PAGE_SIZE,
  civilDateSchema,
  orderKindSchema,
  type FinanceInstallmentsInput,
} from "@lazuli/validators";

export const SEARCH_MAX_LENGTH = 80;
const CENTS_PER_REAL = 100;
export const INSTALLMENT_STATUSES = [
  "OVERDUE",
  "DUE_THIS_MONTH",
  "UPCOMING",
  "PAID",
  "WAIVED",
] as const;
type InstallmentStatus = (typeof INSTALLMENT_STATUSES)[number];
export const INSTALLMENT_STATUS_LABELS: Record<InstallmentStatus, string> = {
  OVERDUE: copyPt.overdue,
  DUE_THIS_MONTH: copyPt.dueThisMonth,
  UPCOMING: copyPt.upcoming,
  PAID: copyPt.paidFeminine,
  WAIVED: copyPt.waivedFeminine,
};
type InstallmentOrigin = (typeof orderKindSchema.options)[number];

export type InstallmentParams = {
  studentId?: string | null;
  payerId?: string | null;
  status: string | null;
  search: string | null;
  situations: string | null;
  origins: string | null;
  dueFrom: string | null;
  dueTo: string | null;
  amountFrom: string | null;
  amountTo: string | null;
};

export type InstallmentFilterPatch = Partial<
  Pick<
    InstallmentParams,
    | "status"
    | "situations"
    | "origins"
    | "dueFrom"
    | "dueTo"
    | "amountFrom"
    | "amountTo"
    | "studentId"
    | "payerId"
  >
>;

export type InstallmentFilters = {
  studentId?: string;
  payerId?: string;
  status: "vencidas" | null;
  search: string;
  situations: InstallmentStatus[];
  origins: InstallmentOrigin[];
  dueFrom: string;
  dueTo: string;
  amountFrom: string;
  amountTo: string;
  page: number;
  pageSize: FinanceInstallmentsInput["pageSize"];
};

export function hasInstallmentFilters(filters: InstallmentFilters): boolean {
  return Boolean(
    filters.studentId ||
    filters.payerId ||
    filters.search ||
    filters.status ||
    filters.situations.length > 0 ||
    filters.origins.length > 0 ||
    filters.dueFrom ||
    filters.dueTo ||
    filters.amountFrom ||
    filters.amountTo,
  );
}

function validStatuses(value: string | null): InstallmentStatus[] {
  if (!value) return [];
  return [
    ...new Set(
      value
        .split(",")
        .filter((status): status is InstallmentStatus =>
          INSTALLMENT_STATUSES.includes(status as InstallmentStatus),
        ),
    ),
  ];
}

function validOrigins(value: string | null): InstallmentOrigin[] {
  if (!value) return [];
  return [
    ...new Set(
      value
        .split(",")
        .filter((origin): origin is InstallmentOrigin =>
          orderKindSchema.options.includes(origin as InstallmentOrigin),
        ),
    ),
  ];
}

export function normalizeFilters(
  params: InstallmentParams,
  pagination: Pick<InstallmentFilters, "page" | "pageSize">,
): InstallmentFilters {
  const situations = validStatuses(params.situations);
  const dueFrom = validDate(params.dueFrom);
  const dueTo = validDate(params.dueTo);
  const amountFrom = validAmount(params.amountFrom);
  const amountTo = validAmount(params.amountTo);
  const dueRange = orderedRange({ from: dueFrom, to: dueTo });
  const amountRange = orderedRange({ from: amountFrom, to: amountTo, compareValue: Number });
  return {
    ...(params.studentId ? { studentId: params.studentId } : {}),
    ...(params.payerId ? { payerId: params.payerId } : {}),
    status: params.status === "vencidas" ? "vencidas" : null,
    search: (params.search ?? "").slice(0, SEARCH_MAX_LENGTH),
    situations: normalizedSituations(params.status, situations),
    origins: validOrigins(params.origins),
    dueFrom: dueRange.from,
    dueTo: dueRange.to,
    amountFrom: amountRange.from,
    amountTo: amountRange.to,
    ...pagination,
  };
}

function orderedRange({
  from,
  to,
  compareValue = (value) => value,
}: {
  from: string;
  to: string;
  compareValue?: (value: string) => string | number;
}): { from: string; to: string } {
  if (from && to && compareValue(from) > compareValue(to)) return { from: "", to: "" };
  return { from, to };
}

function validDate(value: string | null): string {
  return value && civilDateSchema.safeParse(value).success ? value : "";
}

function validAmount(value: string | null): string {
  return value && validCents(value) !== undefined ? value : "";
}

function normalizedSituations(
  status: string | null,
  situations: InstallmentStatus[],
): InstallmentStatus[] {
  if (status === "vencidas") return [];
  if (status === "pagas" && situations.length === 0) return ["PAID"];
  return situations;
}

export function searchPatch(value: string): Pick<InstallmentParams, "search"> {
  return { search: value.slice(0, SEARCH_MAX_LENGTH) || null };
}

export function situationPatch(values: string[]): Pick<InstallmentParams, "status" | "situations"> {
  if (values.length === 1 && values[0] === "OVERDUE") {
    return { status: "vencidas", situations: null };
  }
  return { status: null, situations: values.join(",") || null };
}

function validCents(value: string): number | undefined {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/u.test(value)) return undefined;
  const cents = Math.round(Number(value) * CENTS_PER_REAL);
  return Number.isSafeInteger(cents) ? cents : undefined;
}

function dueRangeInput(
  filters: InstallmentFilters,
): Pick<FinanceInstallmentsInput, "dueFrom" | "dueTo"> {
  const dueFrom = filters.dueFrom || undefined;
  const dueTo = filters.dueTo || undefined;
  if (dueFrom && dueTo && dueFrom > dueTo) return {};
  return { ...(dueFrom ? { dueFrom } : {}), ...(dueTo ? { dueTo } : {}) };
}

function amountRangeInput(
  filters: InstallmentFilters,
): Pick<FinanceInstallmentsInput, "amountFromCents" | "amountToCents"> {
  const amountFromCents = validCents(filters.amountFrom);
  const amountToCents = validCents(filters.amountTo);
  if (
    amountFromCents !== undefined &&
    amountToCents !== undefined &&
    amountFromCents > amountToCents
  )
    return {};
  return {
    ...(amountFromCents === undefined ? {} : { amountFromCents }),
    ...(amountToCents === undefined ? {} : { amountToCents }),
  };
}

export function queryInput(filters: InstallmentFilters): FinanceInstallmentsInput {
  const grouped = filters.status === "vencidas" || filters.situations.length > 0;
  return {
    ...(filters.studentId ? { studentId: filters.studentId } : {}),
    ...(filters.payerId ? { payerId: filters.payerId } : {}),
    view: installmentView(filters, grouped),
    page: filters.page,
    pageSize: grouped ? FINANCE_OVERDUE_PAYERS_PAGE_SIZE : filters.pageSize,
    search: filters.search.trim(),
    ...(filters.situations.length > 0 ? { statuses: filters.situations } : {}),
    ...(filters.origins.length > 0 ? { origins: filters.origins } : {}),
    ...dueRangeInput(filters),
    ...amountRangeInput(filters),
  };
}

function installmentView(
  filters: InstallmentFilters,
  grouped: boolean,
): FinanceInstallmentsInput["view"] {
  if (filters.status === "vencidas") return "overdue";
  return grouped ? "grouped" : "all";
}
