import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { ContractRestructurePreview, ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { lockInstallments } from "./payment-store.js";
import { loadSettlementItems } from "./settlement-data.js";
import { termsSelect, previewTerms } from "./restructure-terms.js";
import { tuitionChanges, type OrderChange, type Term } from "./restructure-schedule.js";
import { materialChanges, saveMaterials, type CancelMaterial } from "./restructure-materials.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

const hash = (value: object): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Request = { values: ContractRestructurePreview; now: Date; staffUserId: string };
type Confirmation = Request & {
  cancelMaterialOrder: CancelMaterial | undefined;
  values: ContractRestructureConfirm;
  actorName: string;
};
type Result = { contractId: string; restructureId: string };
type Preview = Term & {
  terms: ReturnType<typeof previewTerms>;
  contractId: string;
  version: string;
  orders: OrderChange[];
};
type Plan = {
  preview: Preview;
  today: string;
  studentId: string;
  tuition: ReturnType<typeof tuitionChanges>;
  materials: Awaited<ReturnType<typeof materialChanges>>;
};

function contractTerm(
  contract: {
    startsOn: Date | null;
    endsOn: Date | null;
    terminatedAt: Date | null;
    renewals: { startsOn: Date | null }[];
  },
  extendEndsOn: string | undefined,
): Term {
  const startsOn = contract.startsOn && toDateOnlyString(contract.startsOn);
  const endsOn = contract.endsOn && toDateOnlyString(contract.endsOn);
  if (extendEndsOn) {
    if (contract.terminatedAt || !endsOn || extendEndsOn <= endsOn)
      throw badRequest("Confira a nova data de término do contrato.");
    if (
      contract.renewals.some(
        (row) => row.startsOn && toDateOnlyString(row.startsOn) <= extendEndsOn,
      )
    )
      throw badRequest("A prorrogação não pode sobrepor a renovação.");
  }
  return { startsOn, endsOn, resultingEndsOn: extendEndsOn ?? endsOn };
}

const restructureSelect = {
  ...termsSelect,
  studentId: true,
  updatedAt: true,
  startsOn: true,
  endsOn: true,
  terminatedAt: true,
  renewals: {
    where: { deletedAt: null, terminatedAt: null },
    select: { startsOn: true },
    orderBy: { id: "asc" },
  },
  plannedBooks: { orderBy: { semester: "asc" } },
  orders: {
    where: { deletedAt: null, cancelledAt: null, kind: { in: ["TUITION", "MATERIAL"] } },
    orderBy: { id: "asc" },
    select: {
      id: true,
      kind: true,
      updatedAt: true,
      principalAmountCents: true,
      material: { select: { name: true } },
      installments: {
        orderBy: { id: "asc" },
        select: { id: true, sequenceNumber: true, deletedAt: true },
      },
    },
  },
} satisfies Prisma.ContractSelect;

async function planChanges(database: FinanceDatabase, request: Request): Promise<Plan> {
  const {
    values: { contractId, operations, extendEndsOn },
    now,
    staffUserId,
  } = request;
  const today = saoPauloDateOnly(now);
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: restructureSelect,
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  const terms = previewTerms(contract, operations);
  const term = contractTerm(contract, extendEndsOn);
  const { orders, studentId } = contract;
  const ids = orders.flatMap((order) =>
    order.installments.filter((row) => !row.deletedAt).map((row) => row.id),
  );
  const loaded = await loadSettlementItems(database, ids);
  const items = loaded.toSorted((left, right) => left.id.localeCompare(right.id));
  const tuition = tuitionChanges(operations, { orders, items, term, today, now });
  const materials = await materialChanges(database, {
    orders,
    items,
    term,
    operations,
    staffUserId,
  });
  const changes = [...tuition, ...materials.map((row) => row.change)];
  const version = hash({
    contractId,
    contract,
    term,
    today,
    operations,
    items,
    changes,
    materials,
  });
  return {
    preview: { contractId, version, ...term, terms, orders: changes },
    tuition,
    materials,
    today,
    studentId,
  };
}

export async function previewContractRestructure(
  database: FinanceDatabase,
  request: Request,
): Promise<Preview> {
  const { preview } = await planChanges(database, request);
  return preview;
}

async function lockSchedule(database: FinanceDatabase, contractId: string): Promise<void> {
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contractId}::uuid FOR UPDATE`;
  await database.$queryRaw`SELECT id FROM "Order" WHERE contract_id = ${contractId}::uuid ORDER BY id FOR UPDATE`;
  const rows = await database.installment.findMany({
    where: { order: { contractId, deletedAt: null, cancelledAt: null }, deletedAt: null },
    select: { id: true },
  });
  await lockInstallments(database, rows.map((row) => row.id).toSorted());
}

async function saveTuition(
  database: FinanceDatabase,
  input: { change: Plan["tuition"][number]; staffUserId: string; now: Date },
): Promise<void> {
  const {
    change: { orderId, removed, added },
    staffUserId,
    now,
  } = input;
  if (removed.length > 0)
    await database.installment.updateMany({
      where: { orderId, id: { in: removed.map((row) => row.installmentId) } },
      data: { deletedAt: now, updatedById: staffUserId },
    });
  if (added.length > 0)
    await database.installment.createMany({
      data: added.map((line) => ({
        ...line,
        orderId,
        dueDate: toDateOnly(line.dueDate),
        createdById: staffUserId,
        updatedById: staffUserId,
      })),
    });
  // Order stores nominal principal. Existing adjustments are still applied by the ledger.
  const totals = await database.installment.aggregate({
    where: { orderId, deletedAt: null },
    _count: true,
    _sum: { amountCents: true },
    _min: { dueDate: true },
  });
  await database.order.update({
    where: { id: orderId },
    data: {
      principalAmountCents: totals._sum.amountCents ?? 0,
      installmentCount: totals._count,
      // Contract detail and material purchases still need an anchor for an empty schedule.
      ...(totals._min.dueDate && { firstDueDate: totals._min.dueDate }),
      updatedById: staffUserId,
    },
  });
}

export async function confirmContractRestructure(
  database: FinanceDatabase,
  request: Confirmation,
): Promise<Result> {
  const { values, staffUserId, actorName, now } = request;
  const { commandId, contractId, reason, extendEndsOn } = values;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId}, 0))`;
  const fingerprint = hash(values);
  const previous = await database.contractRestructure.findUnique({ where: { commandId } });
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw badRequest("Esta confirmação já foi usada para outro remanejamento.");
    return { contractId, restructureId: previous.id };
  }
  await lockSchedule(database, contractId);
  const plan = await planChanges(database, request);
  if (plan.preview.version !== values.version)
    throw badRequest("O contrato ou as parcelas mudaram. Atualize a prévia antes de confirmar.");
  const termsChanged = values.operations.some((row) => row.type === "SET_TERMS");
  if (extendEndsOn || termsChanged)
    await database.contract.update({
      where: { id: contractId },
      data: {
        ...(extendEndsOn && { endsOn: toDateOnly(extendEndsOn) }),
        ...(termsChanged && plan.preview.terms.after),
      },
    });
  for (const change of plan.tuition) await saveTuition(database, { change, staffUserId, now });
  const materialOrderIds = await saveMaterials(database, {
    cancelMaterialOrder: request.cancelMaterialOrder,
    materials: plan.materials,
    studentId: plan.studentId,
    contractId,
    staffUserId,
    now,
    reason,
  });
  const audit = await database.contractRestructure.create({
    data: {
      commandId,
      contractId,
      reason,
      fingerprint,
      actorId: staffUserId,
      actorName,
      effectiveDate: toDateOnly(plan.today),
      snapshot: { ...plan.preview, operations: values.operations, materialOrderIds },
    },
  });
  return { contractId, restructureId: audit.id };
}
