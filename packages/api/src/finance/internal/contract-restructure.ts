import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import { nearestContractUnits, saoPauloDateOnly } from "@lazuli/domain";
import type { ContractRestructurePreview, ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest, conflict, notFound } from "../../trpc/errors.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { floorWarning, termsSelect, previewTerms, type FloorWarning } from "./restructure-terms.js";
import {
  tuitionChanges,
  tuitionWarnings,
  type OrderChange,
  type RestructureWarning,
  type Term,
} from "./restructure-schedule.js";
import { lockSchedule, saveTuition } from "./restructure-save.js";
import { expandShift, type Shift } from "./restructure-shift.js";
import { changesText, restructureReason } from "./restructure-reason.js";
import { readTuitionState, undoData } from "./restructure-state.js";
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
  /** Renewals prefill their duration from here, so it follows an extended term. */
  resultingDurationMonths: number | null;
  /** How many installments a shift moves and which stay; null for other changes. */
  shift: Shift | null;
  orders: OrderChange[];
  warnings: (RestructureWarning | FloorWarning)[];
};
type Plan = {
  preview: Preview;
  today: string;
  studentId: string;
  tuition: ReturnType<typeof tuitionChanges>;
  materials: Awaited<ReturnType<typeof materialChanges>>;
};

type ContractRow = {
  startsOn: Date | null;
  endsOn: Date | null;
  terminatedAt: Date | null;
  renewals: { startsOn: Date | null }[];
};

function contractTerm(contract: ContractRow, extendEndsOn: string | undefined): Term {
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

type Loaded = {
  contract: Prisma.ContractGetPayload<{ select: typeof restructureSelect }>;
  items: SettlementItem[];
  /** Everything a preview rests on, before any requested change. */
  state: string;
};
const VERSION_SEPARATOR = ".";

/**
 * A shift takes the term with it, up to the last due date. The agreed months do not change: the
 * same installments are only paid later. A term that cannot grow leaves a warning per installment.
 */
function stretchedEnd(
  contract: Pick<ContractRow, "endsOn" | "terminatedAt" | "renewals">,
  shift: Shift | null,
): string | undefined {
  if (!shift || !contract.endsOn || contract.terminatedAt) return undefined;
  const { lastDueDate } = shift;
  const renewed = contract.renewals.some(
    (row) => row.startsOn && toDateOnlyString(row.startsOn) <= lastDueDate,
  );
  return !renewed && lastDueDate > toDateOnlyString(contract.endsOn) ? lastDueDate : undefined;
}

function resultingDuration(
  current: number | null,
  { term, extended }: { term: Term; extended: boolean },
): number | null {
  if (!extended || !term.startsOn || !term.resultingEndsOn) return current;
  return nearestContractUnits({ start: term.startsOn, end: term.resultingEndsOn });
}

const restructureSelect = {
  ...termsSelect,
  durationMonths: true,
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
      dueDay: true,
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

async function loadContract(database: FinanceDatabase, contractId: string): Promise<Loaded> {
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: restructureSelect,
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  const ids = contract.orders.flatMap((order) =>
    order.installments.filter((row) => !row.deletedAt).map((row) => row.id),
  );
  const loaded = await loadSettlementItems(database, ids);
  const items = loaded.toSorted((left, right) => left.id.localeCompare(right.id));
  return { contract, items, state: hash({ contract, items }) };
}

async function planChanges(
  database: FinanceDatabase,
  { request, loaded }: { request: Request; loaded: Loaded },
): Promise<Plan> {
  const {
    values: { contractId, operations, extendEndsOn },
    now,
    staffUserId,
  } = request;
  const { contract, items } = loaded;
  const { orders, studentId } = contract;
  const today = saoPauloDateOnly(now);
  const terms = previewTerms(contract, operations);
  const expanded = expandShift(operations, { items, orders });
  const { shift } = expanded;
  const term = contractTerm(contract, extendEndsOn ?? stretchedEnd(contract, shift));
  const tuition = tuitionChanges(expanded.operations, { orders, items, term, today, now });
  const materials = await materialChanges(database, {
    orders,
    items,
    term,
    operations,
    staffUserId,
  });
  const changes = [...tuition, ...materials.map((row) => row.change)];
  const planned = hash({ contractId, term, today, operations, terms, changes, materials });
  const version = `${loaded.state}${VERSION_SEPARATOR}${planned}`;
  return {
    preview: {
      contractId,
      version,
      ...term,
      resultingDurationMonths: resultingDuration(contract.durationMonths, {
        term,
        extended: Boolean(extendEndsOn),
      }),
      terms,
      shift,
      orders: changes,
      warnings: [...floorWarning(terms), ...tuitionWarnings(tuition, { term, today })],
    },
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
  const loaded = await loadContract(database, request.values.contractId);
  const { preview } = await planChanges(database, { request, loaded });
  return preview;
}

async function saveContract(
  database: FinanceDatabase,
  { values, preview }: { values: ContractRestructureConfirm; preview: Preview },
): Promise<void> {
  const { contractId, operations } = values;
  const { resultingEndsOn } = preview;
  const extended = resultingEndsOn !== null && resultingEndsOn !== preview.endsOn;
  const termsChanged = operations.some((row) => row.type === "SET_TERMS");
  if (!extended && !termsChanged) return;
  await database.contract.update({
    where: { id: contractId },
    data: {
      ...(extended && {
        endsOn: toDateOnly(resultingEndsOn),
        durationMonths: preview.resultingDurationMonths,
      }),
      ...(termsChanged && preview.terms.after),
    },
  });
}

export async function confirmContractRestructure(
  database: FinanceDatabase,
  request: Confirmation,
): Promise<Result> {
  const { values, staffUserId, actorName, now } = request;
  const { commandId, contractId } = values;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId}, 0))`;
  const fingerprint = hash(values);
  const previous = await database.contractRestructure.findUnique({ where: { commandId } });
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw badRequest("Esta confirmação já foi usada para outro remanejamento.");
    return { contractId, restructureId: previous.id };
  }
  await lockSchedule(database, contractId);
  const loaded = await loadContract(database, contractId);
  // Before any other check: what was reviewed is gone, so its values would only look mistyped.
  if (values.version.split(VERSION_SEPARATOR)[0] !== loaded.state)
    throw conflict(
      "Este contrato mudou enquanto você editava. Confira os dados atuais e revise de novo.",
    );
  const plan = await planChanges(database, { request, loaded });
  if (plan.preview.version !== values.version)
    throw badRequest("O resultado mudou desde a prévia. Revise de novo antes de confirmar.");
  const reason = restructureReason(values, { tuition: plan.tuition, shift: plan.preview.shift });
  const before = await readTuitionState(database, contractId);
  await saveContract(database, { values, preview: plan.preview });
  const context = { staffUserId, now };
  for (const change of plan.tuition)
    await saveTuition(database, { change, context, keepsDueDay: plan.preview.shift });
  const materialOrderIds = await saveMaterials(database, {
    cancelMaterialOrder: request.cancelMaterialOrder,
    materials: plan.materials,
    studentId: plan.studentId,
    contractId,
    now,
    reason,
  });
  const undo = undoData(before, await readTuitionState(database, contractId));
  const audit = await database.contractRestructure.create({
    data: {
      commandId,
      contractId,
      reason,
      fingerprint,
      actorId: staffUserId,
      actorName,
      effectiveDate: toDateOnly(plan.today),
      snapshot: {
        ...plan.preview,
        operations: values.operations,
        materialOrderIds,
        undo,
        changes: changesText(plan.tuition, plan.preview) || undefined,
      },
    },
  });
  return { contractId, restructureId: audit.id };
}
