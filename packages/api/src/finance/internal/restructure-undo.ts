import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import { saoPauloDateOnly } from "@lazuli/domain";
import { z, type ContractRestructureUndo } from "@lazuli/validators";
import { badRequest, notFound } from "../../trpc/errors.js";
import { interestCorrection, saveInterest } from "./restructure-interest.js";
import { lockSchedule, numberByDueDate, saveOrder } from "./restructure-save.js";
import {
  readTuitionState,
  undoDataSchema,
  type InstallmentState,
  type TuitionState,
  type UndoData,
} from "./restructure-state.js";
import { loadSettlementItems } from "./settlement-data.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

const TERM_FIELDS = new Set(["endsOn", "durationMonths"]);
const snapshotSchema = z.object({
  undo: undoDataSchema.optional(),
  undoes: z.string().optional(),
  materialOrderIds: z.array(z.string()).optional(),
});
type Entry = Prisma.ContractRestructureGetPayload<object> & {
  data: z.infer<typeof snapshotSchema>;
};
type Contract = { terminatedAt: Date | null; renewals: { id: string }[] };
type Situation = { contract: Contract; entries: Entry[]; undone: Set<string>; state: TuitionState };

type InstallmentRow = NonNullable<ReturnType<TuitionState["installments"]["get"]>>;

type HistoryRow = {
  id: string;
  createdAt: Date;
  effectiveDate: string;
  actorName: string;
  reason: string;
  kind: "RESTRUCTURE" | "UNDO";
  /** For an undo, the record it reversed. */
  undoes: string | null;
  undone: boolean;
  /** Why it cannot be undone now, in words staff can act on; null when it can. */
  undoBlockedBy: string | null;
};

const dateBR = (date: string): string => date.split("-").toReversed().join("/");
const label = (entry: Entry): string =>
  `${dateBR(toDateOnlyString(entry.effectiveDate))} (${entry.reason})`;

async function situation(database: FinanceDatabase, contractId: string): Promise<Situation> {
  const contract = await database.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: {
      terminatedAt: true,
      renewals: { where: { deletedAt: null, terminatedAt: null }, select: { id: true } },
    },
  });
  if (!contract) throw notFound("Contrato não encontrado.");
  const rows = await database.contractRestructure.findMany({
    where: { contractId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const entries = rows.map((row) => ({
    ...row,
    data: snapshotSchema.safeParse(row.snapshot).data ?? {},
  }));
  return {
    contract,
    entries,
    undone: new Set(entries.flatMap(({ data }) => data.undoes ?? [])),
    state: await readTuitionState(database, contractId),
  };
}

/** The facts a restructure rests on: two that share any must be undone newest first. */
function touches(undo: UndoData): Set<string> {
  return new Set([
    ...undo.installments.map((row) => row.id),
    ...Object.keys(undo.contract.after).map((field) => (TERM_FIELDS.has(field) ? "term" : "terms")),
  ]);
}

function laterChange(
  entry: Entry,
  { undo, now }: { undo: UndoData; now: Situation },
): string | null {
  const facts = touches(undo);
  const later = now.entries
    .slice(0, now.entries.indexOf(entry))
    .find(
      ({ id, data }) =>
        data.undo && !now.undone.has(id) && [...touches(data.undo)].some((fact) => facts.has(fact)),
    );
  return later ? `Desfaça primeiro a alteração de ${label(later)}.` : null;
}

function contractBlock(undo: UndoData, { contract, state }: Situation): string | null {
  if (contract.terminatedAt) return "O contrato já foi rescindido.";
  const fields = Object.keys(undo.contract.after);
  if (contract.renewals.length > 0 && fields.some((field) => TERM_FIELDS.has(field)))
    return "O contrato já foi renovado a partir da nova data de término. Cancele a renovação primeiro.";
  if (fields.some((field) => state.contract[field] !== undo.contract.after[field]))
    return "As condições do contrato mudaram depois desta alteração. Edite as condições diretamente.";
  return null;
}

const sameIds = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((id) => right.includes(id));

/** What a payment returned in full left behind is not a change of its own. */
function leftovers(after: InstallmentState, row: InstallmentRow): string[] {
  return row.returnedAdjustmentIds.filter((id) => !after.adjustmentIds.includes(id));
}

function installmentBlock(after: InstallmentState, row: InstallmentRow | undefined): string | null {
  if (!row) return "Uma mensalidade desta alteração foi cancelada depois.";
  const current = row.state;
  const ignored = leftovers(after, row);
  const adjustmentIds = current.adjustmentIds.filter((id) => !ignored.includes(id));
  const name = `Parcela ${current.sequenceNumber}`;
  if (current.paidCents > after.paidCents)
    return `${name} recebeu pagamento depois desta alteração. Estorne o pagamento primeiro.`;
  if (current.paidCents < after.paidCents)
    return `${name} teve pagamento estornado depois desta alteração. Faça um novo remanejamento.`;
  if (current.waived !== after.waived)
    return `${name} foi dispensada depois desta alteração. Faça um novo remanejamento.`;
  if (!sameIds(current.agreementIds, after.agreementIds))
    return `${name} teve o vencimento negociado depois desta alteração. Faça um novo remanejamento.`;
  if (!sameIds(adjustmentIds, after.adjustmentIds))
    return `${name} teve encargo, desconto ou redução lançado depois desta alteração. Faça um novo remanejamento.`;
  if (
    current.deleted !== after.deleted ||
    current.dueDate !== after.dueDate ||
    current.amountCents !== after.amountCents
  )
    return `${name} mudou depois desta alteração. Faça um novo remanejamento.`;
  return null;
}

/** The single rule for both the history and the undo itself. */
function blockedBy(entry: Entry, now: Situation): string | null {
  const { undo, undoes, materialOrderIds } = entry.data;
  if (undoes) return "Este registro já é um desfazer. Refaça a alteração, se precisar.";
  if (now.undone.has(entry.id)) return "Esta alteração já foi desfeita.";
  if (materialOrderIds?.length)
    return "Esta alteração incluiu material. Cancele ou registre o material pela ficha do aluno.";
  if (!undo) return "Esta alteração é anterior à opção de desfazer. Faça um novo remanejamento.";
  const installments = undo.installments.map((row) =>
    installmentBlock(row.after, now.state.installments.get(row.id)),
  );
  return (
    laterChange(entry, { undo, now }) ??
    contractBlock(undo, now) ??
    installments.find((block) => block !== null) ??
    null
  );
}

export async function restructureHistory(
  database: FinanceDatabase,
  contractId: string,
): Promise<HistoryRow[]> {
  const now = await situation(database, contractId);
  return now.entries.map((entry) => ({
    id: entry.id,
    createdAt: entry.createdAt,
    effectiveDate: toDateOnlyString(entry.effectiveDate),
    actorName: entry.actorName,
    reason: entry.reason,
    kind: entry.data.undoes ? "UNDO" : "RESTRUCTURE",
    undoes: entry.data.undoes ?? null,
    undone: now.undone.has(entry.id),
    undoBlockedBy: blockedBy(entry, now),
  }));
}

async function restoreInstallment(
  database: FinanceDatabase,
  input: { row: UndoData["installments"][number]; parked: number; staffUserId: string; now: Date },
): Promise<void> {
  const { row, parked, staffUserId, now } = input;
  const { id, before, after } = row;
  if (!before) {
    await database.installment.update({
      where: { id },
      data: { deletedAt: now, updatedById: staffUserId },
    });
    return;
  }
  const added = (field: "adjustmentIds" | "agreementIds"): string[] =>
    after[field].filter((fact) => !before[field].includes(fact));
  // Posted interest the change replaced comes back as the same rows.
  await database.installmentAdjustment.updateMany({
    where: {
      id: { in: before.adjustmentIds.filter((fact) => !after.adjustmentIds.includes(fact)) },
      deletedAt: { not: null },
    },
    data: { deletedAt: null, updatedById: staffUserId },
  });
  await database.installmentAdjustment.updateMany({
    where: { id: { in: added("adjustmentIds") } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  await database.installmentAgreement.deleteMany({ where: { id: { in: added("agreementIds") } } });
  await database.installment.update({
    where: { id },
    data: {
      dueDate: toDateOnly(before.dueDate),
      amountCents: before.amountCents,
      suspendedUntil: before.suspendedUntil && toDateOnly(before.suspendedUntil),
      overdueD30EmailSentAt: before.overdueEmailSentAt,
      // A restored row takes a free number until the whole order is numbered again.
      ...(after.deleted && { deletedAt: null, sequenceNumber: parked }),
      updatedById: staffUserId,
    },
  });
}

/** Interest posted by a returned payment followed the dates being undone; the old ones rule now. */
async function correctLeftovers(
  database: FinanceDatabase,
  input: { undo: UndoData; state: TuitionState; staffUserId: string; now: Date },
): Promise<void> {
  const { undo, state, staffUserId, now } = input;
  const ids = undo.installments
    .filter((row) => row.before && !row.before.deleted)
    .filter((row) => leftovers(row.after, state.installments.get(row.id)!).length > 0)
    .map((row) => row.id);
  if (ids.length === 0) return;
  const clock = { today: saoPauloDateOnly(now), now };
  for (const item of await loadSettlementItems(database, ids)) {
    const correction = interestCorrection(item, clock);
    if (correction)
      await saveInterest(database, { installmentId: item.id, correction, staffUserId, now });
  }
}

async function restore(
  database: FinanceDatabase,
  input: {
    contractId: string;
    undo: UndoData;
    state: TuitionState;
    staffUserId: string;
    now: Date;
  },
): Promise<void> {
  const { contractId, undo, state, staffUserId, now } = input;
  const { endsOn, ...fields } = undo.contract.before;
  if (Object.keys(undo.contract.before).length > 0)
    await database.contract.update({
      where: { id: contractId },
      data: {
        ...fields,
        ...(endsOn !== undefined && {
          endsOn: endsOn === null ? null : toDateOnly(String(endsOn)),
        }),
      },
    });
  // Created rows leave first, so nothing restored can meet them.
  const rows = undo.installments.toSorted(
    (left, right) => Number(left.before !== null) - Number(right.before !== null),
  );
  const highest = Math.max(
    0,
    ...[...state.installments.values()].map((row) => row.state.sequenceNumber),
  );
  for (const [index, row] of rows.entries())
    await restoreInstallment(database, { row, parked: highest + index + 1, staffUserId, now });
  const previous = new Map(
    rows.flatMap((row) => (row.before ? [[row.id, row.before.sequenceNumber] as const] : [])),
  );
  for (const { id: orderId, dueDay } of undo.orders) {
    await numberByDueDate(database, { orderId, staffUserId, previous });
    await saveOrder(database, { orderId, staffUserId, dueDay });
  }
  await correctLeftovers(database, { undo, state, staffUserId, now });
}

type UndoRequest = {
  values: ContractRestructureUndo;
  staffUserId: string;
  actorName: string;
  now: Date;
};

/** Restores what one restructure or terms change replaced, as a new record beside the old one. */
export async function undoContractRestructure(
  database: FinanceDatabase,
  { values, staffUserId, actorName, now }: UndoRequest,
): Promise<{ contractId: string; restructureId: string }> {
  const { commandId, contractId, restructureId } = values;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId}, 0))`;
  const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  const replay = await database.contractRestructure.findUnique({ where: { commandId } });
  if (replay) {
    if (replay.fingerprint !== fingerprint)
      throw badRequest("Esta confirmação já foi usada para outra alteração.");
    return { contractId, restructureId: replay.id };
  }
  await lockSchedule(database, contractId);
  const current = await situation(database, contractId);
  const entry = current.entries.find((row) => row.id === restructureId);
  if (!entry) throw notFound("Alteração não encontrada neste contrato.");
  const blocked = blockedBy(entry, current);
  if (blocked) throw badRequest(blocked);
  const undo = entry.data.undo!;
  // Agreements have no soft delete; the full rows stay in this record.
  const cancelledAgreements = await database.installmentAgreement.findMany({
    where: {
      id: {
        in: undo.installments.flatMap((row) =>
          row.after.agreementIds.filter((id) => !row.before?.agreementIds.includes(id)),
        ),
      },
    },
  });
  await restore(database, { contractId, undo, state: current.state, staffUserId, now });
  const audit = await database.contractRestructure.create({
    data: {
      commandId,
      contractId,
      fingerprint,
      reason: values.reason ?? `Desfeita a alteração de ${label(entry)}`,
      actorId: staffUserId,
      actorName,
      effectiveDate: toDateOnly(saoPauloDateOnly(now)),
      snapshot: {
        undoes: entry.id,
        restored: undo,
        cancelledAgreements: cancelledAgreements.map((row) => ({
          ...row,
          effectiveDate: toDateOnlyString(row.effectiveDate),
          previousDueDate: toDateOnlyString(row.previousDueDate),
          newDueDate: row.newDueDate && toDateOnlyString(row.newDueDate),
          createdAt: row.createdAt.toISOString(),
        })),
      },
    },
  });
  return { contractId, restructureId: audit.id };
}
