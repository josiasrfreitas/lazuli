import { settleRegistrations } from "@lazuli/db/registrations";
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
import {
  assertTermFree,
  contractTerm,
  enrollmentsAfter,
  renewalWithin,
  termWarnings,
  type ContractPeriod,
  type TermWarning,
} from "./restructure-term.js";
import {
  planTerms,
  saveTerms,
  type TermsPlan,
  type TermsReach,
} from "./restructure-terms-scope.js";
import { planDiscount, saveDiscount, type DiscountPlan } from "./restructure-discount.js";
import {
  nominalCents,
  sharedTerms,
  totalReference,
  type TotalReference,
} from "./restructure-total.js";
import { keptTerms, type InstallmentTerms } from "./installment-terms.js";
import type { SaveContext } from "./restructure-move.js";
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
  /** Which installments new terms reach; null when they do not change. */
  termsReach: TermsReach | null;
  contractId: string;
  version: string;
  /** Renewals prefill their duration from here, so it follows a term staff changed. */
  resultingDurationMonths: number | null;
  /** How many installments a shift moves and which stay; null for other changes. */
  shift: Shift | null;
  orders: OrderChange[];
  warnings: (RestructureWarning | FloorWarning | TermWarning)[];
  /** Each date, amount and term, "de X para Y", as the history will tell it. */
  changes: string;
};
type Plan = {
  preview: Preview;
  today: string;
  studentId: string;
  total: TotalReference;
  revisions: TermsPlan["revisions"];
  discounts: DiscountPlan["revisions"];
  tuition: ReturnType<typeof tuitionChanges>;
  materials: Awaited<ReturnType<typeof materialChanges>>;
};

type Loaded = {
  contract: Omit<Prisma.ContractGetPayload<{ select: typeof restructureSelect }>, "renewals"> &
    Pick<ContractPeriod, "renewals">;
  items: SettlementItem[];
  /** Everything a preview rests on, before any requested change. */
  state: string;
};
const VERSION_SEPARATOR = ".";

/**
 * A shift takes the term with it, up to the last due date. The agreed months do not change: the
 * same installments are only paid later. A term that cannot grow leaves a warning per installment.
 */
function stretchedEnd(contract: ContractPeriod, shift: Shift | null): string | undefined {
  if (!shift || !contract.endsOn || contract.terminatedAt) return undefined;
  const { lastDueDate } = shift;
  // Paying later never takes the term into the next enrollment.
  if (renewalWithin(contract, lastDueDate)) return undefined;
  return lastDueDate > toDateOnlyString(contract.endsOn) ? lastDueDate : undefined;
}

/** Only lessons stretch the term; a book paid later does not. */
function lessonShift(
  operations: Request["values"]["operations"],
  { items, shift }: { items: SettlementItem[]; shift: Shift | null },
): Shift | null {
  const shifted = operations.find((row) => row.type === "SHIFT")?.installmentId;
  const lessons = items.some((row) => row.id === shifted && row.order.kind === "TUITION");
  return lessons ? shift : null;
}

function resultingDuration(
  current: number | null,
  { term, chosen }: { term: Term; chosen: boolean },
): number | null {
  if (!chosen || !term.startsOn || !term.resultingEndsOn) return current;
  return nearestContractUnits({ start: term.startsOn, end: term.resultingEndsOn });
}

const restructureSelect = {
  ...termsSelect,
  durationMonths: true,
  studentId: true,
  registrationId: true,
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
  const found = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: restructureSelect,
  });
  if (!found) throw notFound("Contrato não encontrado.");
  const after = await enrollmentsAfter(database, found);
  const contract = { ...found, renewals: [...after, ...found.renewals] };
  const ids = contract.orders.flatMap((order) =>
    order.installments.filter((row) => !row.deletedAt).map((row) => row.id),
  );
  const loaded = await loadSettlementItems(database, ids);
  const items = loaded.toSorted((left, right) => left.id.localeCompare(right.id));
  return { contract, items, state: hash({ contract, items }) };
}

type Clocked = Pick<Request["values"], "operations" | "extendEndsOn"> & {
  clock: { today: string; now: Date };
};
type Tuition = Pick<Plan, "total" | "revisions" | "discounts" | "tuition"> & {
  terms: Preview["terms"];
  reach: TermsReach | null;
  shift: Shift | null;
  term: Term;
  /** Under the new fixed discount, when there is one. */
  items: SettlementItem[];
};
/** The terms, the dates and the amounts of the tuition once everything asked is done. */
function planTuition(
  { contract, items: recorded }: Loaded,
  { operations, extendEndsOn, clock }: Clocked,
): Tuition {
  const { orders } = contract;
  const terms = previewTerms(contract, operations);
  const { shift, operations: expanded } = expandShift(operations, { items: recorded, orders });
  const { items, revisions: discounts } = planDiscount(recorded, {
    terms,
    operations: expanded,
    today: clock.today,
  });
  const tuitionShift = lessonShift(operations, { items, shift });
  const term = contractTerm(contract, extendEndsOn ?? stretchedEnd(contract, tuitionShift));
  assertTermFree(contract, term);
  const total = totalReference(terms.after);
  const bases = new Map(recorded.map((item) => [item.id, nominalCents(item)]));
  const revision = planTerms(items, { total, bases, operations: expanded, terms, clock });
  const { revisions, reach } = revision;
  const context = { orders, items, revised: revision.items, term, ...clock };
  const tuition = tuitionChanges(expanded, context);
  return { terms, reach, shift, term, items, total, revisions, discounts, tuition };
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
  const { contract } = loaded;
  const { orders, studentId } = contract;
  const today = saoPauloDateOnly(now);
  const planned = planTuition(loaded, { operations, extendEndsOn, clock: { today, now } });
  const { terms, reach, shift, term, items, total, revisions, discounts, tuition } = planned;
  const materials = await materialChanges(database, {
    orders,
    items,
    term,
    operations,
    staffUserId,
  });
  const changes = [...tuition, ...materials.map((row) => row.change)];
  const fingerprint = hash({
    contractId,
    term,
    today,
    operations,
    terms,
    revisions,
    discounts,
    reach,
    changes,
    materials,
  });
  const version = `${loaded.state}${VERSION_SEPARATOR}${fingerprint}`;
  return {
    preview: {
      contractId,
      version,
      ...term,
      resultingDurationMonths: resultingDuration(contract.durationMonths, {
        term,
        chosen: Boolean(extendEndsOn),
      }),
      terms,
      termsReach: reach,
      shift,
      orders: changes,
      warnings: [
        ...floorWarning(terms),
        ...termWarnings(term, { items, tuition }),
        ...tuitionWarnings(tuition, { term, today }),
      ],
      changes: changesText(tuition, { ...term, terms }),
    },
    total,
    revisions,
    discounts,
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
  const termChanged = resultingEndsOn !== null && resultingEndsOn !== preview.endsOn;
  const termsChanged = operations.some((row) => row.type === "SET_TERMS");
  if (!termChanged && !termsChanged) return;
  const { studentId } = await database.contract.update({
    where: { id: contractId },
    data: {
      ...(termChanged && {
        endsOn: toDateOnly(resultingEndsOn),
        durationMonths: preview.resultingDurationMonths,
      }),
      ...(termsChanged && preview.terms.after),
    },
    select: { studentId: true },
  });
  if (termChanged) await settleRegistrations(database, [studentId]);
}

/** What a new installment of each amount keeps; null follows the contract. */
function termsOfNew({ total, preview }: Plan): (amountCents: number) => InstallmentTerms | null {
  const contract = keptTerms(preview.terms.after);
  return (baseCents) => total && sharedTerms(contract, { reference: total, baseCents });
}

async function savePlanned(
  database: FinanceDatabase,
  { plan, context }: { plan: Plan; context: SaveContext },
): Promise<void> {
  const termsFor = termsOfNew(plan);
  for (const change of plan.tuition)
    await saveTuition(database, { change, context, termsFor, keepsDueDay: plan.preview.shift });
}

/** What staff reviewed, planned again under the lock; anything else has to be reviewed again. */
async function reviewedPlan(database: FinanceDatabase, request: Confirmation): Promise<Plan> {
  const { contractId, version } = request.values;
  await lockSchedule(database, contractId);
  const loaded = await loadContract(database, contractId);
  // Before any other check: what was reviewed is gone, so its values would only look mistyped.
  if (version.split(VERSION_SEPARATOR)[0] !== loaded.state)
    throw conflict(
      "Este contrato mudou enquanto você editava. Confira os dados atuais e revise de novo.",
    );
  const plan = await planChanges(database, { request, loaded });
  if (plan.preview.version !== version)
    throw badRequest("O resultado mudou desde a prévia. Revise de novo antes de confirmar.");
  return plan;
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
  const plan = await reviewedPlan(database, request);
  const reason = restructureReason(values, { ...plan, shift: plan.preview.shift });
  const before = await readTuitionState(database, contractId);
  await saveContract(database, { values, preview: plan.preview });
  await saveDiscount(database, { revisions: plan.discounts, staffUserId, now });
  await saveTerms(database, { revisions: plan.revisions, staffUserId, now });
  await savePlanned(database, { plan, context: { staffUserId, now } });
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
        changes: plan.preview.changes || undefined,
      },
    },
  });
  return { contractId, restructureId: audit.id };
}
