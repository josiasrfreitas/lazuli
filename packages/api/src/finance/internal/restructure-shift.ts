import { addCalendarMonths } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { SettlementItem } from "./settlement-data.js";
import { netCents } from "./settlement-history.js";
import { toDateOnlyString } from "./shared.js";

type Operation = ContractRestructurePreview["operations"][number];
type ShiftOperation = Extract<Operation, { type: "SHIFT" }>;
/** An installment inside the shifted stretch that keeps its date, and why. */
type Kept = { sequenceNumber: number; dueDate: string; reason: "PAID" | "NEGOTIATED" };
export type Shift = {
  fromSequenceNumber: number;
  movedCount: number;
  months: number;
  dueDay: number | null;
  lastDueDate: string;
  kept: Kept[];
};
type Order = { id: string; dueDay: number };

const DAY_START = 8;
const FIRST_DAY = "01";
const LAST_DAY = 31;
const MONTH_LENGTH = 7;

/** 31/01, 28/02 and 31/03 share one agreed day, which a short month never replaces. */
function agreedDay(dueDate: string, orderDay: number): number {
  const day = Number(dueDate.slice(DAY_START));
  return dueDate === onDay(dueDate, LAST_DAY) && orderDay > day ? orderDay : day;
}

function onDay(date: string, day: number): string {
  const month = `${date.slice(0, MONTH_LENGTH)}-`;
  const last = lastOfMonth(`${month}${FIRST_DAY}`);
  const wanted = `${month}${String(day).padStart(2, "0")}`;
  return wanted > last ? last : wanted;
}

function lastOfMonth(first: string): string {
  const date = new Date(addCalendarMonths(first, 1));
  date.setUTCDate(0);
  return toDateOnlyString(date);
}

type Target = { operation: ShiftOperation; order: Order };

function shiftedDate(dueDate: string, { operation, order }: Target): string {
  const { months = 0, dueDay } = operation;
  const month = addCalendarMonths(`${dueDate.slice(0, MONTH_LENGTH)}-${FIRST_DAY}`, months);
  return onDay(month, dueDay ?? agreedDay(dueDate, order.dueDay));
}

/** Why an installment keeps its date when the ones before it move; screens show it beforehand. */
export function keptReason(
  item: Pick<SettlementItem, "waivedAt" | "allocations" | "agreements">,
): Kept["reason"] | null {
  if (item.waivedAt) return null;
  if (item.allocations.some((row) => netCents(row) > 0)) return "PAID";
  return item.agreements.length > 0 ? "NEGOTIATED" : null;
}

/** From the chosen installment on, in the order staff read the schedule. */
function stretch(items: SettlementItem[], from: SettlementItem): SettlementItem[] {
  return items
    .filter((item) => item.orderId === from.orderId)
    .toSorted(
      (left, right) => +left.dueDate - +right.dueDate || left.sequenceNumber - right.sequenceNumber,
    )
    .filter(
      (item) =>
        item.dueDate > from.dueDate ||
        (+item.dueDate === +from.dueDate && item.sequenceNumber >= from.sequenceNumber),
    );
}

function shiftStart(
  operation: ShiftOperation,
  { items, orders }: Schedule,
): { from: SettlementItem; order: Order } {
  const from = items.find((row) => row.id === operation.installmentId);
  const order = orders.find((row) => row.id === from?.orderId);
  if (!from || !order) throw badRequest("Selecione parcelas deste contrato.");
  if (keptReason(from))
    throw badRequest(
      `Parcela ${from.sequenceNumber}: já tem pagamento ou negociação. Comece por uma parcela em aberto.`,
    );
  return { from, order };
}

type Schedule = { items: SettlementItem[]; orders: Order[] };
type MoveTo = { type: "MOVE"; installmentId: string; dueDate: string };

/** Rewrites a shift as one move per installment, so previews, limits and undo treat it as such. */
export function expandShift(
  operations: Operation[],
  schedule: Schedule,
): { operations: Operation[]; shift: Shift | null } {
  const shifts = operations.filter((row) => row.type === "SHIFT");
  const [operation] = shifts;
  if (!operation) return { operations, shift: null };
  if (shifts.length > 1) throw badRequest("Adie um trecho de parcelas por vez.");
  const { from, order } = shiftStart(operation, schedule);
  const kept: Kept[] = [];
  const moves: MoveTo[] = [];
  for (const { id, sequenceNumber, dueDate: due, ...item } of stretch(schedule.items, from)) {
    const reason = keptReason(item);
    const current = toDateOnlyString(due);
    const dueDate = shiftedDate(current, { operation, order });
    if (reason) kept.push({ sequenceNumber, dueDate: current, reason });
    else if (dueDate !== current) moves.push({ type: "MOVE", installmentId: id, dueDate });
  }
  const lastDueDate = moves
    .map((row) => row.dueDate)
    .toSorted()
    .at(-1);
  if (!lastDueDate)
    throw badRequest(
      "As parcelas já vencem nessas datas. Informe quantos meses adiar ou outro dia de vencimento.",
    );
  const { months = 0, dueDay = null } = operation;
  return {
    operations: operations.flatMap<Operation>((row) => (row === operation ? moves : [row])),
    shift: {
      fromSequenceNumber: from.sequenceNumber,
      movedCount: moves.length,
      months,
      dueDay,
      lastDueDate,
      kept,
    },
  };
}
