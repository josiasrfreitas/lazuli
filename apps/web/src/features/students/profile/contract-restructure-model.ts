import copyPt from "../../../i18n/pt";
import type { ContractRestructurePreview, FinanceInstallmentRow } from "@lazuli/validators";

const CENTS_PER_REAL = 100;
const MONEY = /^\d+(?:,\d{1,2})?$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

export type ScheduleRow = Pick<
  FinanceInstallmentRow,
  | "installmentId"
  | "orderId"
  | "origin"
  | "sequenceNumber"
  | "dueDate"
  | "expectedAmountCents"
  | "paidAmountCents"
  | "status"
>;
export type DraftLine = { key: string; dueDate: string; amount: string };
export type RestructureAction = "redistribute" | "remove";
/** What staff are building: which open installments move, how, and any extra ones. */
export type RestructureDraft = {
  selected: readonly string[];
  action: RestructureAction;
  lines: readonly DraftLine[];
  added: readonly DraftLine[];
  endsOn: string;
};
export type DraftErrors = Partial<Record<string, string>>;
type Operation = ContractRestructurePreview["operations"][number];
export type RestructureInput = Omit<ContractRestructurePreview, "contractId">;

export const EMPTY_DRAFT: RestructureDraft = {
  selected: [],
  action: "redistribute",
  lines: [],
  added: [],
  endsOn: "",
};

/** The contract's tuition, in due-date order: the only charges remanejar moves. */
export function tuitionRows(rows: readonly ScheduleRow[]): ScheduleRow[] {
  return rows
    .filter((row) => row.origin === "TUITION")
    .toSorted(
      (left, right) =>
        left.dueDate.localeCompare(right.dueDate) || left.sequenceNumber - right.sequenceNumber,
    );
}

/** Paid principal never moves: only untouched, collectible installments can be selected. */
export function isMovable(row: ScheduleRow): boolean {
  return row.status !== "PAID" && row.status !== "WAIVED" && row.paidAmountCents === 0;
}

/** Why a row cannot be selected, in the words of the charges table. */
export function lockedReason(row: ScheduleRow): string | null {
  if (isMovable(row)) return null;
  if (row.status === "WAIVED") return copyPt.waivedFeminine;
  return copyPt.restructureLockedPaid;
}

let lineCount = 0;
export function newLine(dueDate = "", amount = ""): DraftLine {
  lineCount += 1;
  return { key: `line-${lineCount}`, dueDate, amount };
}

/** Choosing installments proposes their own dates, each sharing the open total equally. */
export function withSelection(
  draft: RestructureDraft,
  { selected, rows }: { selected: readonly string[]; rows: readonly ScheduleRow[] },
): RestructureDraft {
  const dates = rows
    .filter((row) => selected.includes(row.installmentId))
    .map((row) => row.dueDate);
  return { ...draft, selected, lines: dates.map((date) => newLine(date)) };
}

export function parseCents(text: string): number | null {
  const trimmed = text.trim().replace(".", ",");
  if (!MONEY.test(trimmed)) return null;
  const cents = Math.round(Number(trimmed.replace(",", ".")) * CENTS_PER_REAL);
  return cents > 0 ? cents : null;
}

function scheduleLine(
  line: DraftLine,
  { errors, prefix }: { errors: DraftErrors; prefix: string },
): { dueDate: string; amountCents?: number } {
  if (!DATE.test(line.dueDate)) errors[`${prefix}.${line.key}`] = copyPt.enterTheDate;
  if (line.amount.trim() === "") return { dueDate: line.dueDate };
  const cents = parseCents(line.amount);
  if (cents === null) errors[`${prefix}.${line.key}`] = copyPt.useANumberLike10Or05;
  return { dueDate: line.dueDate, amountCents: cents ?? 0 };
}

function selectionOperations(
  draft: RestructureDraft,
  { rows, errors }: { rows: readonly ScheduleRow[]; errors: DraftErrors },
): Operation[] {
  if (draft.selected.length === 0) return [];
  if (draft.action === "remove")
    return draft.selected.map((installmentId) => ({ type: "REMOVE" as const, installmentId }));
  const orders = new Set(
    rows.filter((row) => draft.selected.includes(row.installmentId)).map((row) => row.orderId),
  );
  if (orders.size > 1) errors.selection = copyPt.restructureOneOrder;
  if (draft.lines.length === 0) errors.selection = copyPt.enterTheDate;
  const schedule = draft.lines.map((line) => scheduleLine(line, { errors, prefix: "lines" }));
  return [{ type: "REDISTRIBUTE" as const, installmentIds: [...draft.selected], schedule }];
}

function addedOperations(
  draft: RestructureDraft,
  { orderId, errors }: { orderId: string | undefined; errors: DraftErrors },
): Operation[] {
  if (!orderId) return [];
  return draft.added.map((line) => {
    const { dueDate, amountCents } = scheduleLine(line, { errors, prefix: "added" });
    if (amountCents === undefined) errors[`added.${line.key}`] = copyPt.enterAValue;
    return { type: "ADD" as const, orderId, dueDate, amountCents: amountCents ?? 0 };
  });
}

/** The preview request, or the fields to fix first. */
export function draftOperations(
  draft: RestructureDraft,
  { rows, endsOn }: { rows: readonly ScheduleRow[]; endsOn: string | null },
): { input: RestructureInput; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const chosen = rows.find((row) => draft.selected.includes(row.installmentId));
  const orderId = chosen?.orderId ?? rows[0]?.orderId;
  const operations = [
    ...selectionOperations(draft, { rows, errors }),
    ...addedOperations(draft, { orderId, errors }),
  ];
  const extend = draft.endsOn !== "" && draft.endsOn !== endsOn;
  if (extend && !DATE.test(draft.endsOn)) errors.endsOn = copyPt.enterTheDate;
  if (operations.length === 0) errors.selection = copyPt.restructureNothingChosen;
  return {
    input: { operations, ...(extend ? { extendEndsOn: draft.endsOn } : {}) },
    errors,
  };
}
