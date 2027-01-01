import { settleRegistrations } from "@lazuli/db/registrations";
import type { Prisma } from "@lazuli/db";
import { createHash } from "node:crypto";
import { saoPauloDateOnly } from "@lazuli/domain";
import { z, type ContractRestructureUndo } from "@lazuli/validators";
import { badRequest, conflict, notFound } from "../../trpc/errors.js";
import { installmentTerms } from "./installment-terms.js";
import { correctInterest } from "./restructure-interest.js";
import { lockSchedule, numberByDueDate, saveOrder } from "./restructure-save.js";
import {
  readTuitionState,
  undoDataSchema,
  type InstallmentState,
  type TuitionState,
  type UndoData,
} from "./restructure-state.js";
import { isSettled, saveInstallmentTerms } from "./restructure-terms-scope.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { termsOn } from "./student-ledger-charge.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

const TERM_FIELDS = new Set(["endsOn", "durationMonths"]);
const snapshotSchema = z.object({
  undo: undoDataSchema.optional(),
  undoes: z.string().optional(),
  changes: z.string().optional(),
  materialOrderIds: z.array(z.string()).optional(),
});
type Entry = Prisma.ContractRestructureGetPayload<object> & {
  data: z.infer<typeof snapshotSchema>;
};
type Contract = { terminatedAt: Date | null; renewals: { createdAt: Date }[] };
type Situation = {
  contract: Contract;
  entries: Entry[];
  undone: Set<string>;
  state: TuitionState;
  /** The installments whose terms some change wrote. */
  items: Map<string, SettlementItem>;
};

type InstallmentRow = NonNullable<ReturnType<TuitionState["installments"]["get"]>>;

type HistoryRow = {
  id: string;
  createdAt: Date;
  effectiveDate: string;
  actorName: string;
  reason: string;
  kind: "RESTRUCTURE" | "UNDO";
  /** What became of each date and amount, "de X para Y"; null when no installment changed. */
  changes: string | null;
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
      renewals: { where: { deletedAt: null, terminatedAt: null }, select: { createdAt: true } },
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
  const ids = entries.flatMap(({ data }) => (data.undo?.terms ?? []).map(({ id }) => id));
  const items = ids.length > 0 ? await loadSettlementItems(database, [...new Set(ids)]) : [];
  return {
    contract,
    entries,
    undone: new Set(entries.flatMap(({ data }) => data.undoes ?? [])),
    state: await readTuitionState(database, contractId),
    items: new Map(items.map((item) => [item.id, item])),
  };
}

/** The facts a restructure rests on: two that share any must be undone newest first. */
function touches(undo: UndoData): Set<string> {
  return new Set([
    ...undo.installments.map((row) => row.id),
    ...Object.keys(undo.contract.after).map((field) => (TERM_FIELDS.has(field) ? "term" : "terms")),
    ...(undo.terms?.length ? ["terms"] : []),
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

function contractBlock(
  { undo, since }: { undo: UndoData; since: Date },
  { contract, state }: Situation,
): string | null {
  if (contract.terminatedAt) return "O contrato já foi encerrado.";
  const fields = Object.keys(undo.contract.after);
  // A renewal that already existed did not start from this change.
  const renewed = contract.renewals.some((row) => row.createdAt > since);
  if (renewed && fields.some((field) => TERM_FIELDS.has(field)))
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
  if (!row) return "Uma cobrança desta alteração foi cancelada depois.";
  const current = row.state;
  const ignored = leftovers(after, row);
  const adjustmentIds = current.adjustmentIds.filter((id) => !ignored.includes(id));
  const name = `Parcela ${current.sequenceNumber}`;
  if (current.paidCents > after.paidCents)
    return `${name} recebeu pagamento depois desta alteração. Cancele o recebimento primeiro.`;
  if (current.paidCents < after.paidCents)
    return `${name} teve recebimento cancelado ou devolvido depois desta alteração. Faça um novo remanejamento.`;
  if (current.waived !== after.waived)
    return `${name} foi dispensada depois desta alteração. Faça um novo remanejamento.`;
  if (!sameIds(current.agreementIds, after.agreementIds))
    return `${name} teve uma negociação feita ou desfeita depois desta alteração. Faça um novo remanejamento.`;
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

/** In money, as staff agree them: the sheet may store another percentage for the same amount. */
function termsText(item: SettlementItem): string {
  const terms = installmentTerms(item);
  const { lateFee, interest, punctuality } = termsOn(item.amountCents, {
    interestPct: terms?.interestRatePctMonthly ?? 0,
    punctualityPct: terms?.punctualityDiscountPct ?? 0,
    lateFeeCents: terms?.fixedLateFeeCents ?? 0,
    discountCents: item.adjustments
      .filter(({ role }) => role === "FIXED_DISCOUNT")
      .reduce((sum, row) => sum - row.amountCents, 0),
  });
  return JSON.stringify([lateFee, interest, punctuality]);
}

/** Terms agreed since for an installment still owed would be lost; a settled one keeps them. */
function termsBlock(
  { after }: NonNullable<UndoData["terms"]>[number],
  item: SettlementItem | undefined,
): string | null {
  if (!item || isSettled(item)) return null;
  if (termsText(item) === termsText({ ...item, agreedTerms: after })) return null;
  return `Parcela ${item.sequenceNumber} teve multa, juros ou desconto em dia alterados depois desta alteração. Desfaça essa mudança no histórico da ficha do aluno ou ajuste direto na cobrança.`;
}

/** The single rule for both the history and the undo itself. */
function blockedBy(entry: Entry, now: Situation): string | null {
  const { undo, undoes, materialOrderIds } = entry.data;
  if (undoes) return "Este registro já é um desfazer. Refaça a alteração, se precisar.";
  if (now.undone.has(entry.id)) return "Esta alteração já foi desfeita.";
  if (materialOrderIds?.length)
    return "Esta alteração incluiu material. Cancele ou registre o material pela ficha do aluno.";
  if (!undo) return "Esta alteração é anterior à opção de desfazer. Faça um novo remanejamento.";
  const installments = [
    ...undo.installments.map((row) =>
      installmentBlock(row.after, now.state.installments.get(row.id)),
    ),
    ...(undo.terms ?? []).map((row) => termsBlock(row, now.items.get(row.id))),
  ];
  return (
    laterChange(entry, { undo, now }) ??
    contractBlock({ undo, since: entry.createdAt }, now) ??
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
    changes: entry.data.changes ?? null,
    kind: entry.data.undoes ? "UNDO" : "RESTRUCTURE",
    undoes: entry.data.undoes ?? null,
    undone: now.undone.has(entry.id),
    undoBlockedBy: blockedBy(entry, now),
  }));
}

/** Who undoes, when and why, as kept beside everything taken back. */
type Undoer = { staffUserId: string; actorName: string; reason: string; now: Date };

async function restoreInstallment(
  database: FinanceDatabase,
  input: { row: UndoData["installments"][number]; parked: number; undoer: Undoer },
): Promise<void> {
  const { row, parked, undoer } = input;
  const { staffUserId, actorName, reason, now } = undoer;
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
  await database.installmentAdjustment.updateMany({
    where: { id: { in: added("adjustmentIds") } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  // A fixed discount the change replaced is the one that counts again.
  await database.installmentAdjustment.updateMany({
    where: {
      id: { in: before.adjustmentIds.filter((id) => !after.adjustmentIds.includes(id)) },
      deletedAt: { not: null },
    },
    data: { deletedAt: null, updatedById: staffUserId },
  });
  await database.installmentAgreement.updateMany({
    where: { id: { in: added("agreementIds") }, deletedAt: null },
    data: {
      deletedAt: now,
      undoneById: staffUserId,
      undoneByName: actorName,
      undoReason: reason,
    },
  });
  await database.installment.update({
    where: { id },
    data: {
      dueDate: toDateOnly(before.dueDate),
      amountCents: before.amountCents,
      suspendedUntil: before.suspendedUntil && toDateOnly(before.suspendedUntil),
      overdueD30EmailSentAt: before.overdueEmailSentAt,
      ...(before.cardFeeCents !== undefined && { plannedCardFeeCents: before.cardFeeCents }),
      // A restored row takes a free number until the whole order is numbered again.
      ...(after.deleted && { deletedAt: null, sequenceNumber: parked }),
      updatedById: staffUserId,
    },
  });
}

/** Corrections follow the dates and amounts, so the restored ones need their own. */
async function correctRestored(
  database: FinanceDatabase,
  input: { undo: UndoData; previous: SettlementItem[]; staffUserId: string; now: Date },
): Promise<void> {
  const { undo, previous, staffUserId, now } = input;
  const restored = new Set(
    undo.installments.filter((row) => row.before && !row.before.deleted).map((row) => row.id),
  );
  const had = new Map(previous.map((item) => [item.id, installmentTerms(item)]));
  const items = await loadSettlementItems(database, [...new Set([...had.keys(), ...restored])]);
  const revised = items.filter((item) => {
    const terms = had.get(item.id);
    return terms && JSON.stringify(terms) !== JSON.stringify(installmentTerms(item));
  });
  // Settled since then under the undone terms: it keeps them, or it would open again.
  for (const item of revised.filter((row) => isSettled(row)))
    await saveInstallmentTerms(database, {
      installmentId: item.id,
      stored: had.get(item.id) ?? null,
    });
  const open = items.filter(
    (item) => restored.has(item.id) || (revised.includes(item) && !isSettled(item)),
  );
  await correctInterest(database, { items: open, staffUserId, now });
}

async function restore(
  database: FinanceDatabase,
  input: {
    contractId: string;
    undo: UndoData;
    state: TuitionState;
    undoer: Undoer;
  },
): Promise<void> {
  const { contractId, undo, state, undoer } = input;
  const { staffUserId, now } = undoer;
  const active = [...state.installments].filter(([, row]) => !row.state.deleted);
  const previousItems = await loadSettlementItems(
    database,
    active.map(([id]) => id),
  );
  const { endsOn, ...fields } = undo.contract.before;
  if (Object.keys(undo.contract.before).length > 0) {
    const { studentId } = await database.contract.update({
      where: { id: contractId },
      data: {
        ...fields,
        ...(endsOn !== undefined && {
          endsOn: endsOn === null ? null : toDateOnly(String(endsOn)),
        }),
      },
      select: { studentId: true },
    });
    await settleRegistrations(database, [studentId]);
  }
  for (const row of undo.terms ?? [])
    await saveInstallmentTerms(database, { installmentId: row.id, stored: row.before });
  // Created rows leave first, so nothing restored can meet them.
  const rows = undo.installments.toSorted(
    (left, right) => Number(left.before !== null) - Number(right.before !== null),
  );
  const highest = Math.max(
    0,
    ...[...state.installments.values()].map((row) => row.state.sequenceNumber),
  );
  for (const [index, row] of rows.entries())
    await restoreInstallment(database, { row, parked: highest + index + 1, undoer });
  const previous = new Map(
    rows.flatMap((row) => (row.before ? [[row.id, row.before.sequenceNumber] as const] : [])),
  );
  for (const { id: orderId, dueDay, sale } of undo.orders) {
    await numberByDueDate(database, { orderId, staffUserId, previous });
    await saveOrder(database, { orderId, staffUserId, dueDay });
    if (sale) await database.materialOrder.update({ where: { orderId }, data: sale });
  }
  await correctRestored(database, { undo, previous: previousItems, staffUserId, now });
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
  // The history already hid the button, so the screen that asked is out of date.
  if (blocked) throw conflict(blocked);
  const undo = entry.data.undo!;
  const reason = values.reason ?? `Desfeita a alteração de ${label(entry)}`;
  const undoer = { staffUserId, actorName, reason, now };
  await restore(database, { contractId, undo, state: current.state, undoer });
  const audit = await database.contractRestructure.create({
    data: {
      commandId,
      contractId,
      fingerprint,
      reason,
      actorId: staffUserId,
      actorName,
      effectiveDate: toDateOnly(saoPauloDateOnly(now)),
      snapshot: { undoes: entry.id, restored: undo },
    },
  });
  return { contractId, restructureId: audit.id };
}
