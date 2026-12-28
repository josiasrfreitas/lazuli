import { randomUUID } from "node:crypto";
import type { ContractRestructurePreview, ContractMaterialInput } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { claimPlannedBooks, materialOrderData } from "./contract-materials.js";
import { assertBooksNotSold } from "./material-resale.js";
import { remainingAllocationCents } from "./payment-net.js";
import type { OrderChange, Term } from "./restructure-schedule.js";
import type { SettlementItem } from "./settlement-data.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Context = {
  operations: ContractRestructurePreview["operations"];
  orders: {
    id: string;
    kind: string;
    principalAmountCents: number;
    material: { name: string } | null;
  }[];
  items: SettlementItem[];
  staffUserId: string;
  term: Term;
};
type Change =
  | { change: OrderChange; orderId: string }
  | {
      change: OrderChange;
      data: Awaited<ReturnType<typeof materialOrderData>>;
      material: ContractMaterialInput;
    };

function cancellation(orderId: string, context: Context): Change {
  const order = context.orders.find((row) => row.id === orderId && row.kind === "MATERIAL");
  if (!order) throw badRequest("Escolha um material deste contrato.");
  const rows = context.items.filter((row) => row.orderId === orderId);
  if (
    rows.some((row) =>
      row.allocations.some((allocation) => remainingAllocationCents(allocation) > 0),
    )
  )
    throw badRequest("Cancele o recebimento antes de cancelar o material.");
  return {
    orderId,
    change: {
      orderId,
      kind: "MATERIAL",
      materialName: order.material?.name ?? null,
      beforeCents: order.principalAmountCents,
      afterCents: 0,
      removed: rows
        .filter((row) => !row.waivedAt)
        .map((row) => ({
          installmentId: row.id,
          sequenceNumber: row.sequenceNumber,
          dueDate: toDateOnlyString(row.dueDate),
          amountCents: row.amountCents,
          chargesCents: 0,
        })),
      added: [],
      moved: [],
      renumbered: [],
    },
  };
}

export async function materialChanges(
  database: FinanceDatabase,
  context: Context,
): Promise<Change[]> {
  const { operations, term, staffUserId } = context;
  const cancellations = operations
    .filter((row) => row.type === "CANCEL_MATERIAL")
    .map((row) => row.orderId);
  if (new Set(cancellations).size !== cancellations.length) throw badRequest("Material repetido.");
  const result = cancellations.map((id) => cancellation(id, context));
  const additions = operations.filter((row) => row.type === "ADD_MATERIAL");
  if (additions.length === 0) return result;
  if (!term.startsOn || !term.resultingEndsOn) throw badRequest("Confira a vigência do contrato.");
  const period = { start: term.startsOn, end: term.resultingEndsOn };
  const settings = await database.financeSettings.findUnique({ where: { id: "singleton" } });
  for (const { firstDueDate, material } of additions) {
    const data = await materialOrderData({
      database,
      material,
      staffUserId,
      firstDueDate,
      period,
      settings,
    });
    result.push({
      material,
      data,
      change: {
        orderId: null,
        kind: "MATERIAL",
        materialName: data.material.create.name,
        beforeCents: 0,
        afterCents: data.principalAmountCents,
        removed: [],
        added: data.installments.create.map(({ sequenceNumber, dueDate, amountCents }) => ({
          sequenceNumber,
          dueDate: toDateOnlyString(dueDate),
          amountCents,
        })),
        moved: [],
        renumbered: [],
      },
    });
  }
  return result;
}

export type CancelMaterial = (
  values: { orderId: string; commandId: string; reason: string },
  now: Date,
) => Promise<{ orderId: string }>;

export async function saveMaterials(
  database: FinanceDatabase,
  input: {
    cancelMaterialOrder: CancelMaterial | undefined;
    materials: Change[];
    studentId: string;
    contractId: string;
    now: Date;
    reason: string;
  },
): Promise<string[]> {
  const { contractId, studentId, materials } = input;
  if (materials.length === 0) return [];
  const slots = await database.contractBook.findMany({
    where: { contractId },
    orderBy: { semester: "asc" },
  });
  const ids: string[] = [];
  for (const row of materials) {
    if ("orderId" in row) {
      if (!input.cancelMaterialOrder) throw badRequest("Cancelamento de material indisponível.");
      const cancelled = await input.cancelMaterialOrder(
        { orderId: row.orderId, commandId: randomUUID(), reason: input.reason },
        input.now,
      );
      ids.push(cancelled.orderId);
    } else {
      const { material, data } = row;
      await assertBooksNotSold(database, { studentId, stageIds: material.stageIds });
      await claimPlannedBooks(database, { values: { contractId, material }, slots });
      const order = await database.order.create({
        data: { ...data, contract: { connect: { id: contractId } } },
      });
      ids.push(order.id);
    }
  }
  return ids;
}
