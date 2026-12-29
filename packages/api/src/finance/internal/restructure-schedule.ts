import { redistributePrincipal } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { adjustedPrincipalCents, reductionLine } from "./contract-renegotiation.js";
import { moveLine, type Move } from "./restructure-move.js";
import { agreedDueDate } from "./restructure-save.js";
import { fixedOf } from "./restructure-total.js";
import type { SettlementItem } from "./settlement-data.js";
import { toDateOnlyString } from "./shared.js";

const MAX_CENTS = 2_147_483_647;
type Operation = ContractRestructurePreview["operations"][number];
type Line = {
  sequenceNumber: number;
  dueDate: string;
  amountCents: number;
  /** Written on it apart; `amountCents` is already without it. */
  fixedDiscountCents?: number | undefined;
};
type Removal = Line & { installmentId: string; chargesCents: number };
type Renumbered = { installmentId: string; from: number; to: number };
/** Limits staff may cross on purpose; the preview names each one before confirmation. */
export type RestructureWarning = {
  sequenceNumber: number;
  dueDate: string;
  /** Only for a book's installment; tuition has none. */
  materialName?: string;
} & (
  | { code: "OUTSIDE_TERM" | "PAST_DUE_DATE" | "HAS_PAYMENTS" | "WAIVED" }
  | { code: "CHARGES_CHANGED" | "POSTED_INTEREST"; beforeCents: number; afterCents: number }
);
type WithoutLine<T> = T extends object
  ? Omit<T, "sequenceNumber" | "dueDate" | "materialName">
  : never;
type Warning = WithoutLine<RestructureWarning>;
export type OrderChange = {
  orderId: string | null;
  kind: "TUITION" | "MATERIAL";
  materialName: string | null;
  beforeCents: number;
  afterCents: number;
  removed: Removal[];
  added: Line[];
  moved: Move[];
  /** Kept installments whose number changed, so older documents can still be matched. */
  renumbered: Renumbered[];
};
export type Term = {
  startsOn: string | null;
  endsOn: string | null;
  resultingEndsOn: string | null;
};
type Order = { id: string; kind: string; material: { name: string } | null };
type Context = {
  term: Term;
  orders: Order[];
  items: SettlementItem[];
  /** The same installments under the terms this change leaves. */
  revised: Map<string, SettlementItem>;
  today: string;
  now: Date;
};
export type TuitionChange = OrderChange & { orderId: string };

function removeLine(item: SettlementItem, context: Context): Removal {
  if (item.waivedAt) throw badRequest("Parcela dispensada não pode ser remanejada.");
  const line = reductionLine(item, context);
  if (line.paidCents > 0) throw badRequest("Parcela com pagamento não pode ser removida.");
  if (line.openPrincipalCents <= 0)
    throw badRequest("Selecione uma parcela com principal em aberto.");
  const fixedDiscountCents = fixedOf(item);
  return {
    ...(fixedDiscountCents > 0 && { fixedDiscountCents }),
    installmentId: item.id,
    sequenceNumber: item.sequenceNumber,
    dueDate: line.dueDate,
    amountCents: line.openPrincipalCents,
    chargesCents: line.chargesCents,
  };
}

function replaceLines(
  operation: Extract<Operation, { type: "REDISTRIBUTE" }>,
  removed: Removal[],
): Omit<Line, "sequenceNumber">[] {
  const { schedule } = operation;
  // Fully typed amounts set their own total; blank ones share the open principal of the sources.
  const typed = schedule.every((row) => row.amountCents !== undefined);
  const base: { amountCents?: number | undefined }[] = typed ? schedule : removed;
  const total = operation.totalCents ?? base.reduce((sum, row) => sum + (row.amountCents ?? 0), 0);
  try {
    return redistributePrincipal(total, schedule);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "Confira os vencimentos.");
  }
}

function append(plan: TuitionChange, line: Omit<Line, "sequenceNumber">): void {
  const { dueDate, amountCents, fixedDiscountCents } = line;
  plan.added.push({
    sequenceNumber: 0,
    dueDate,
    amountCents,
    ...(fixedDiscountCents && { fixedDiscountCents }),
  });
  plan.afterCents += amountCents;
}

function initialPlan({ id: orderId, material }: Order, items: SettlementItem[]): TuitionChange {
  const beforeCents = items
    .filter((item) => item.orderId === orderId)
    .reduce((sum, item) => sum + adjustedPrincipalCents(item), 0);
  return {
    orderId,
    kind: material ? "MATERIAL" : "TUITION",
    materialName: material?.name ?? null,
    beforeCents,
    afterCents: beforeCents,
    removed: [],
    added: [],
    moved: [],
    renumbered: [],
  };
}

function select(ids: string[], context: Context): SettlementItem[] {
  return ids.map((id) => {
    const item = context.items.find((row) => row.id === id);
    if (!item) throw badRequest("Selecione parcelas deste contrato.");
    return item;
  });
}

function assertUnplanned(plan: TuitionChange, item: SettlementItem): void {
  if ([...plan.removed, ...plan.moved].some((row) => row.installmentId === item.id))
    throw badRequest("Parcela repetida.");
}

function subtract(plan: TuitionChange, input: { item: SettlementItem; context: Context }): Removal {
  const { item, context } = input;
  if (item.orderId !== plan.orderId) throw badRequest("Redistribua parcelas de um pedido por vez.");
  assertUnplanned(plan, item);
  const line = removeLine(item, context);
  plan.removed.push(line);
  plan.afterCents -= line.amountCents;
  return line;
}

function checkTotal(plan: TuitionChange, items: SettlementItem[]): void {
  const removed = new Set(plan.removed.map((row) => row.installmentId));
  const remaining = items.filter((row) => row.orderId === plan.orderId && !removed.has(row.id));
  const nominal =
    remaining.reduce((sum, row) => sum + row.amountCents, 0) +
    plan.moved.reduce((sum, row) => sum + row.nominalChangeCents, 0) +
    plan.added.reduce((sum, row) => sum + row.amountCents, 0);
  if (nominal > MAX_CENTS || plan.afterCents > MAX_CENTS)
    throw badRequest("O total do pedido ultrapassa o limite permitido.");
}

type TuitionOperation = Extract<Operation, { type: "REMOVE" | "ADD" | "REDISTRIBUTE" | "MOVE" }>;

function sources(operation: TuitionOperation, context: Context): SettlementItem[] {
  if (operation.type === "ADD") return [];
  return select(
    operation.type === "REDISTRIBUTE" ? operation.installmentIds : [operation.installmentId],
    context,
  );
}

function applyOperation(
  plan: TuitionChange,
  input: { operation: TuitionOperation; selected: SettlementItem[]; context: Context },
): void {
  const { operation, selected, context } = input;
  if (operation.type === "MOVE") {
    const item = selected[0]!;
    assertUnplanned(plan, item);
    const move = moveLine(operation, {
      ...context,
      item,
      revised: context.revised.get(item.id) ?? item,
    });
    plan.moved.push(move);
    plan.afterCents += move.nominalChangeCents;
    return;
  }
  const removed = selected.map((item) => subtract(plan, { item, context }));
  if (operation.type === "ADD") append(plan, operation);
  if (operation.type === "REDISTRIBUTE")
    for (const line of replaceLines(operation, removed)) append(plan, line);
}

/** Numbers the resulting schedule 1..n in due-date order; removed rows keep their old number. */
function renumber(plan: TuitionChange, items: SettlementItem[]): void {
  const removed = new Set(plan.removed.map((row) => row.installmentId));
  const moves = new Map(plan.moved.map((row) => [row.installmentId, row]));
  const kept = items
    .filter((item) => item.orderId === plan.orderId && !removed.has(item.id))
    .toSorted((left, right) => left.sequenceNumber - right.sequenceNumber)
    .map((item) => {
      const move = moves.get(item.id);
      return {
        dueDate: move?.resultingDueDate ?? toDateOnlyString(agreedDueDate(item)),
        assign: (to: number): void => {
          if (move) move.resultingSequenceNumber = to;
          const from = item.sequenceNumber;
          if (from !== to) plan.renumbered.push({ installmentId: item.id, from, to });
        },
      };
    });
  const added = plan.added.map((line) => ({
    dueDate: line.dueDate,
    assign: (to: number): void => {
      line.sequenceNumber = to;
    },
  }));
  // Sorting is stable: on the same date, existing installments come before new ones.
  const schedule = [...kept, ...added].toSorted((left, right) =>
    left.dueDate.localeCompare(right.dueDate),
  );
  for (const [index, row] of schedule.entries()) row.assign(index + 1);
}

function outsideTerm(dueDate: string, { startsOn, resultingEndsOn }: Term): boolean {
  return Boolean(
    (startsOn && dueDate < startsOn) || (resultingEndsOn && dueDate > resultingEndsOn),
  );
}

function dateWarnings(row: Move, { term, today }: Pick<Context, "term" | "today">): Warning[] {
  const { dueDate, resultingDueDate, waived } = row;
  if (resultingDueDate === dueDate) return [];
  const owedCents = waived ? 0 : row.resultingAmountCents + row.resultingChargesCents;
  const warnings: Warning[] = [];
  if (outsideTerm(resultingDueDate, term)) warnings.push({ code: "OUTSIDE_TERM" });
  if (resultingDueDate < today && owedCents > 0) warnings.push({ code: "PAST_DUE_DATE" });
  return warnings;
}

function moveWarnings(row: Move, context: Pick<Context, "term" | "today">): Warning[] {
  const { chargesCents, resultingChargesCents, postedInterest } = row;
  const warnings = dateWarnings(row, context);
  if (chargesCents !== resultingChargesCents)
    warnings.push({
      code: "CHARGES_CHANGED",
      beforeCents: chargesCents,
      afterCents: resultingChargesCents,
    });
  if (postedInterest && postedInterest.beforeCents !== postedInterest.afterCents)
    warnings.push({
      code: "POSTED_INTEREST",
      beforeCents: postedInterest.beforeCents,
      afterCents: postedInterest.afterCents,
    });
  if (row.paidCents > 0) warnings.push({ code: "HAS_PAYMENTS" });
  if (row.waived) warnings.push({ code: "WAIVED" });
  return warnings;
}

function addWarnings(
  { dueDate }: Line,
  { term, today }: Pick<Context, "term" | "today">,
): Warning[] {
  const warnings: Warning[] = [];
  if (outsideTerm(dueDate, term)) warnings.push({ code: "OUTSIDE_TERM" });
  if (dueDate < today) warnings.push({ code: "PAST_DUE_DATE" });
  return warnings;
}

const named = ({ materialName }: OrderChange): { materialName?: string } =>
  materialName === null ? {} : { materialName };

export function tuitionWarnings(
  changes: OrderChange[],
  context: Pick<Context, "term" | "today">,
): RestructureWarning[] {
  const added = changes.flatMap((plan) =>
    plan.added.map((line) => ({
      line: { ...named(plan), sequenceNumber: line.sequenceNumber, dueDate: line.dueDate },
      warnings: addWarnings(line, context),
    })),
  );
  const moved = changes.flatMap((plan) =>
    plan.moved.map((row) => ({
      line: {
        ...named(plan),
        sequenceNumber: row.resultingSequenceNumber,
        dueDate: row.resultingDueDate,
      },
      warnings: moveWarnings(row, context),
    })),
  );
  return [...added, ...moved]
    .toSorted((left, right) => left.line.sequenceNumber - right.line.sequenceNumber)
    .flatMap(({ line, warnings }) => warnings.map((warning) => ({ ...warning, ...line })));
}

/** A book's installment changes date and amount; its other changes go through the sale. */
function assertChangeable(
  order: Order | undefined,
  ...[operations, operation]: [Operation[], TuitionOperation]
): asserts order is Order {
  if (!order || (order.kind !== "TUITION" && operation.type !== "MOVE"))
    throw badRequest("Selecione mensalidades deste contrato.");
  if (operations.some((row) => row.type === "CANCEL_MATERIAL" && row.orderId === order.id))
    throw badRequest("Cancele o material ou mude a parcela dele, não os dois de uma vez.");
}

/** Changes to installments that already exist: tuition, and the date and amount of books. */
export function tuitionChanges(operations: Operation[], context: Context): TuitionChange[] {
  const plans = new Map<string, TuitionChange>();
  const tuition = operations.filter(
    (row): row is TuitionOperation =>
      row.type === "REMOVE" ||
      row.type === "ADD" ||
      row.type === "REDISTRIBUTE" ||
      row.type === "MOVE",
  );
  for (const operation of tuition) {
    const selected = sources(operation, context);
    const id = operation.type === "ADD" ? operation.orderId : selected[0]!.orderId;
    const order = context.orders.find((row) => row.id === id);
    assertChangeable(order, operations, operation);
    const plan = plans.get(id) ?? initialPlan(order, context.items);
    plans.set(id, plan);
    applyOperation(plan, { operation, selected, context });
  }
  for (const plan of plans.values()) {
    checkTotal(plan, context.items);
    renumber(plan, context.items);
  }
  return [...plans.values()];
}
