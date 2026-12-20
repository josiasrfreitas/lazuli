import { redistributePrincipal } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { adjustedPrincipalCents, reductionLine } from "./contract-renegotiation.js";
import type { SettlementItem } from "./settlement-data.js";

const MAX_CENTS = 2_147_483_647;
type Operation = ContractRestructurePreview["operations"][number];
type Line = { sequenceNumber: number; dueDate: string; amountCents: number };
type Removal = Line & { installmentId: string; chargesCents: number };
export type OrderChange = {
  orderId: string | null;
  kind: "TUITION" | "MATERIAL";
  materialName: string | null;
  beforeCents: number;
  afterCents: number;
  removed: Removal[];
  added: Line[];
};
export type Term = {
  startsOn: string | null;
  endsOn: string | null;
  resultingEndsOn: string | null;
};
type Order = {
  id: string;
  kind: string;
  installments: { sequenceNumber: number }[];
};
type Context = {
  term: Term;
  orders: Order[];
  items: SettlementItem[];
  today: string;
  now: Date;
};
type TuitionChange = OrderChange & { orderId: string };

function removeLine(item: SettlementItem, context: Context): Removal {
  if (item.waivedAt) throw badRequest("Parcela dispensada não pode ser remanejada.");
  const line = reductionLine(item, context);
  if (line.paidCents > 0) throw badRequest("Parcela com pagamento não pode ser removida.");
  if (line.openPrincipalCents <= 0)
    throw badRequest("Selecione uma parcela com principal em aberto.");
  return {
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
  const total = operation.totalCents ?? removed.reduce((sum, row) => sum + row.amountCents, 0);
  try {
    return redistributePrincipal(total, operation.schedule);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "Confira os vencimentos.");
  }
}

function append(
  plan: TuitionChange,
  input: { line: Omit<Line, "sequenceNumber">; order: Order; term: Term },
): void {
  const { line, order, term } = input;
  if (
    !term.startsOn ||
    !term.resultingEndsOn ||
    line.dueDate < term.startsOn ||
    line.dueDate > term.resultingEndsOn
  )
    throw badRequest("O vencimento deve estar na vigência do contrato.");
  let last = 0;
  for (const row of order.installments) last = Math.max(last, row.sequenceNumber);
  plan.added.push({
    sequenceNumber: last + plan.added.length + 1,
    dueDate: line.dueDate,
    amountCents: line.amountCents,
  });
  plan.afterCents += line.amountCents;
}

function initialPlan(orderId: string, items: SettlementItem[]): TuitionChange {
  const beforeCents = items
    .filter((item) => item.orderId === orderId)
    .reduce((sum, item) => sum + adjustedPrincipalCents(item), 0);
  return {
    orderId,
    kind: "TUITION",
    materialName: null,
    beforeCents,
    afterCents: beforeCents,
    removed: [],
    added: [],
  };
}

function select(ids: string[], context: Context): SettlementItem[] {
  return ids.map((id) => {
    const item = context.items.find((row) => row.id === id);
    if (!item) throw badRequest("Selecione parcelas deste contrato.");
    return item;
  });
}

function subtract(plan: TuitionChange, input: { item: SettlementItem; context: Context }): Removal {
  const { item, context } = input;
  if (item.orderId !== plan.orderId) throw badRequest("Redistribua parcelas de um pedido por vez.");
  if (plan.removed.some((row) => row.installmentId === item.id))
    throw badRequest("Parcela repetida.");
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
    plan.added.reduce((sum, row) => sum + row.amountCents, 0);
  if (nominal > MAX_CENTS || plan.afterCents > MAX_CENTS)
    throw badRequest("O total do pedido ultrapassa o limite permitido.");
}

function sources(
  operation: Exclude<Operation, { type: "ADD_MATERIAL" | "CANCEL_MATERIAL" | "SET_TERMS" }>,
  context: Context,
): SettlementItem[] {
  if (operation.type === "ADD") return [];
  return select(
    operation.type === "REMOVE" ? [operation.installmentId] : operation.installmentIds,
    context,
  );
}

export function tuitionChanges(operations: Operation[], context: Context): TuitionChange[] {
  const plans = new Map<string, TuitionChange>();
  const tuition = operations.filter(
    (row) => row.type === "REMOVE" || row.type === "ADD" || row.type === "REDISTRIBUTE",
  );
  for (const operation of tuition) {
    const selected = sources(operation, context);
    const id = operation.type === "ADD" ? operation.orderId : selected[0]!.orderId;
    const order = context.orders.find((row) => row.id === id && row.kind === "TUITION");
    if (!order) throw badRequest("Selecione mensalidades deste contrato.");
    const plan = plans.get(id) ?? initialPlan(id, context.items);
    plans.set(id, plan);
    const removed = selected.map((item) => subtract(plan, { item, context }));
    if (operation.type === "ADD") append(plan, { line: operation, order, term: context.term });
    if (operation.type === "REDISTRIBUTE")
      for (const line of replaceLines(operation, removed))
        append(plan, { line, order, term: context.term });
  }
  for (const plan of plans.values()) checkTotal(plan, context.items);
  return [...plans.values()];
}
