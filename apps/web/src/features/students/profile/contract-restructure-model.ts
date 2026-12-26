import copyPt from "../../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { redistributePrincipal } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";

const CENTS_PER_REAL = 100;
const MAX_SHIFT_MONTHS = 60;
const LAST_DAY = 31;
const MONEY = /^\d+(?:,\d{1,2})?$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** Open principal and charges come apart from the server, so the screen and the preview agree. */
export type ScheduleRow = RouterOutputs["finance"]["contractRestructureSchedule"]["rows"][number];
/** A line of the plan; `installmentId` ties it to the installment it moves. */
export type DraftLine = {
  key: string;
  dueDate: string;
  amount: string;
  installmentId?: string;
  /** Waived or paid: only the date may change. */
  dateOnly?: boolean;
};
/** What the draft is checked against; an emptied contract has an order but no rows. */
export type RestructureSource = {
  rows: readonly ScheduleRow[];
  orderId: string | null;
  endsOn: string | null;
};
export type RestructureAction = "redistribute" | "shift" | "remove";
/** How far the first chosen installment and the unpaid ones after it go. */
export type ShiftDraft = { months: string; dueDay: string };
/** What staff are building: which installments move, how, and any extra ones. */
export type RestructureDraft = {
  selected: readonly string[];
  action: RestructureAction;
  lines: readonly DraftLine[];
  added: readonly DraftLine[];
  shift: ShiftDraft;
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
  shift: { months: "1", dueDay: "" },
  endsOn: "",
};

/** Payments and waivers are facts: those installments may change date, never amount or existence. */
export function isDateOnly(row: ScheduleRow): boolean {
  return row.waived || row.paidCents > 0 || row.openPrincipalCents === 0;
}

let lineCount = 0;
export function newLine(dueDate = "", amount = ""): DraftLine {
  lineCount += 1;
  return { key: `line-${lineCount}`, dueDate, amount };
}

function amountText(cents: number): string {
  return (cents / CENTS_PER_REAL).toFixed(2).replace(".", ",");
}

function installmentLine(row: ScheduleRow): DraftLine {
  return {
    ...newLine(row.dueDate, amountText(row.openPrincipalCents || row.amountCents)),
    installmentId: row.installmentId,
    dateOnly: isDateOnly(row),
  };
}

/** Choosing an installment proposes its own date and amount, and keeps what was already typed. */
export function withSelection(
  draft: RestructureDraft,
  { selected, rows }: { selected: readonly string[]; rows: readonly ScheduleRow[] },
): RestructureDraft {
  if (selected.length === 0) return { ...draft, selected, lines: [] };
  const chosen = rows.filter((row) => selected.includes(row.installmentId));
  const lines = chosen.flatMap((row) => {
    const typed = draft.lines.find((line) => line.installmentId === row.installmentId);
    // A line removed on purpose stays removed while its installment is still selected.
    if (!typed && draft.selected.includes(row.installmentId)) return [];
    return [typed ?? installmentLine(row)];
  });
  return {
    ...draft,
    selected,
    lines: [...lines, ...draft.lines.filter((line) => !line.installmentId)],
  };
}

export function parseCents(text: string): number | null {
  const trimmed = text.trim().replace(".", ",");
  if (!MONEY.test(trimmed)) return null;
  const cents = Math.round(Number(trimmed.replace(",", ".")) * CENTS_PER_REAL);
  return cents > 0 ? cents : null;
}

type LineCheck = { errors: DraftErrors; prefix: string };
type CheckedLine = { dueDate: string; amountCents?: number };

function scheduleLine(line: DraftLine, { errors, prefix }: LineCheck): CheckedLine {
  if (!DATE.test(line.dueDate)) errors[`${prefix}.${line.key}`] = copyPt.enterTheDate;
  if (line.amount.trim() === "") return { dueDate: line.dueDate };
  const cents = parseCents(line.amount);
  if (cents === null) errors[`${prefix}.${line.key}`] = copyPt.useANumberLike10Or05;
  return { dueDate: line.dueDate, amountCents: cents ?? 0 };
}

/** Blank amounts share what the typed ones leave of the chosen principal; the rest is as typed. */
function planAmounts(
  draft: RestructureDraft,
  { chosen, errors }: { chosen: readonly ScheduleRow[]; errors: DraftErrors },
): Map<string, { dueDate: string; amountCents: number }> {
  const lines = draft.lines.filter((line) => !line.dateOnly);
  const schedule = lines.map((line) => scheduleLine(line, { errors, prefix: "lines" }));
  let amounts = schedule.map((line) => line.amountCents ?? 0);
  if (Object.keys(errors).length === 0 && schedule.some((line) => line.amountCents === undefined)) {
    const total = chosen
      .filter((row) => !isDateOnly(row))
      .reduce((sum, row) => sum + row.openPrincipalCents, 0);
    try {
      amounts = redistributePrincipal(total, schedule).map((line) => line.amountCents);
    } catch {
      errors.selection = copyPt.restructureBlankShare;
    }
  }
  return new Map(
    lines.map((line, index) => [
      line.key,
      { dueDate: line.dueDate, amountCents: amounts[index] ?? 0 },
    ]),
  );
}

function removals(chosen: readonly ScheduleRow[]): Operation[] {
  return chosen.map(({ installmentId }) => ({ type: "REMOVE" as const, installmentId }));
}

function moveOperation(
  line: DraftLine,
  target: { row: ScheduleRow; amountCents: number },
): Operation[] {
  const { row, amountCents } = target;
  const amountChanged = !isDateOnly(row) && amountCents !== row.openPrincipalCents;
  if (line.dueDate === row.dueDate && !amountChanged) return [];
  return [
    {
      type: "MOVE" as const,
      installmentId: row.installmentId,
      dueDate: line.dueDate,
      ...(amountChanged && { amountCents }),
    },
  ];
}

/** A blank field changes nothing; what is typed must be whole and in range. */
function wholeNumber(text: string, max: number): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  const value = Number(trimmed);
  return /^\d{1,2}$/u.test(trimmed) && value <= max ? value : null;
}

function shiftOperation(
  { shift }: RestructureDraft,
  { chosen, errors }: { chosen: readonly ScheduleRow[]; errors: DraftErrors },
): Operation[] {
  const first = chosen.toSorted(
    (left, right) =>
      left.dueDate.localeCompare(right.dueDate) || left.sequenceNumber - right.sequenceNumber,
  )[0];
  if (!first) return [];
  const months = wholeNumber(shift.months, MAX_SHIFT_MONTHS);
  const dueDay = wholeNumber(shift.dueDay, LAST_DAY);
  if (months === null || dueDay === null || months + dueDay === 0) {
    errors.shift = copyPt.restructureShiftInvalid;
    return [];
  }
  return [
    {
      type: "SHIFT",
      installmentId: first.installmentId,
      ...(months > 0 && { months }),
      ...(dueDay > 0 && { dueDay }),
    },
  ];
}

function selectionOperations(
  draft: RestructureDraft,
  { rows, errors }: { rows: readonly ScheduleRow[]; errors: DraftErrors },
): Operation[] {
  const chosen = rows.filter((row) => draft.selected.includes(row.installmentId));
  if (draft.action === "shift") return shiftOperation(draft, { chosen, errors });
  if (draft.action === "remove") {
    if (chosen.some((row) => isDateOnly(row))) errors.selection = copyPt.restructureCannotRemove;
    return removals(chosen);
  }
  for (const line of draft.lines)
    if (line.dateOnly && !DATE.test(line.dueDate))
      errors[`lines.${line.key}`] = copyPt.enterTheDate;
  const amounts = planAmounts(draft, { chosen, errors });
  const kept = new Map(draft.lines.map((line) => [line.installmentId, line]));
  const operations = chosen.flatMap((row) => {
    const line = kept.get(row.installmentId);
    if (!line) return removals([row]);
    return moveOperation(line, { row, amountCents: amounts.get(line.key)?.amountCents ?? 0 });
  });
  const orderId = chosen[0]?.orderId;
  if (!orderId) return operations;
  const extra = draft.lines
    .filter((line) => !line.installmentId)
    .flatMap((line) => amounts.get(line.key) ?? [])
    .map((line) => ({ type: "ADD" as const, orderId, ...line }));
  return [...operations, ...extra];
}

function addedOperations(
  draft: RestructureDraft,
  { orderId, errors }: { orderId: string | null; errors: DraftErrors },
): Operation[] {
  if (!orderId) return [];
  return draft.added.map((line) => {
    const { dueDate, amountCents } = scheduleLine(line, { errors, prefix: "added" });
    if (amountCents === undefined) errors[`added.${line.key}`] = copyPt.enterAValue;
    return { type: "ADD" as const, orderId, dueDate, amountCents: amountCents ?? 0 };
  });
}

function tuitionOrder(draft: RestructureDraft, source: RestructureSource): string | null {
  const { rows, orderId } = source;
  const chosen = rows.find((row) => draft.selected.includes(row.installmentId)) ?? rows[0];
  return chosen?.orderId ?? orderId;
}

/** The preview request, or the fields to fix first. */
export function draftOperations(
  draft: RestructureDraft,
  source: RestructureSource,
): { input: RestructureInput; errors: DraftErrors } {
  const { rows, endsOn } = source;
  const errors: DraftErrors = {};
  const orderId = tuitionOrder(draft, source);
  const operations = [
    ...selectionOperations(draft, { rows, errors }),
    ...addedOperations(draft, { orderId, errors }),
  ];
  const extend = draft.endsOn !== "" && draft.endsOn !== endsOn;
  if (extend && !DATE.test(draft.endsOn)) errors.endsOn = copyPt.enterTheDate;
  if (operations.length === 0 && !extend && !errors.selection && !errors.shift)
    errors.selection = copyPt.restructureNothingChosen;
  return {
    input: { operations, ...(extend ? { extendEndsOn: draft.endsOn } : {}) },
    errors,
  };
}

/** The contract's tuition before and after the draft, or null while a field is still invalid. */
export function draftTotal(
  draft: RestructureDraft,
  source: RestructureSource,
): { beforeCents: number; afterCents: number } | null {
  const { rows } = source;
  const { input, errors } = draftOperations(draft, source);
  const untouched = input.operations.length === 0;
  if (!untouched && Object.keys(errors).length > 0) return null;
  const beforeCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const open = new Map(rows.map((row) => [row.installmentId, row.openPrincipalCents]));
  let afterCents = beforeCents;
  for (const operation of input.operations) {
    if (operation.type === "ADD") afterCents += operation.amountCents;
    if (operation.type === "REMOVE") afterCents -= open.get(operation.installmentId) ?? 0;
    if (operation.type === "MOVE" && operation.amountCents !== undefined)
      afterCents += operation.amountCents - (open.get(operation.installmentId) ?? 0);
  }
  return { beforeCents, afterCents };
}
