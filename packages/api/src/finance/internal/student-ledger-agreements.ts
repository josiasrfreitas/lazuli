import { randomUUID } from "node:crypto";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { settlementHistory } from "./settlement-history.js";
import { replayReceipts } from "./student-ledger-recharge.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import { dateBR, moneyBRL, toDateOnlyString } from "./shared.js";
import { persistTreatmentLine } from "./treatment-confirm.js";
import { undoTreatment } from "./treatment-undo.js";

type Extended = NonNullable<LedgerCharge["extended"]>;
type Change = { now: LedgerCharge; wanted: LedgerCharge };
type Agreement = SettlementItem["agreements"][number];
/** The charge as each agreement left it. */
type Step = { agreement: Agreement; on: string; due: string; forgiven: number };

function stepsOf(agreements: readonly Agreement[]): Step[] {
  const steps: Step[] = [];
  for (const agreement of agreements.toSorted(
    (left, right) => +left.createdAt - +right.createdAt,
  )) {
    const on = toDateOnlyString(agreement.effectiveDate);
    const before = steps.at(-1);
    const sameDay = before?.on === on ? before.forgiven : 0;
    steps.push({
      agreement,
      on,
      due: toDateOnlyString(agreement.newDueDate ?? agreement.previousDueDate),
      forgiven: sameDay + agreement.reductionCents,
    });
  }
  return steps;
}

const isAt = (step: Step, { due, extended }: LedgerCharge): boolean =>
  extended !== null &&
  step.on === extended.on &&
  step.due === due &&
  step.forgiven === (extended.forgiven ?? 0);

/** Money that came in after the agreement was worked out with it, so another goes on top. */
const receivedAfter = ({ allocations }: SettlementItem, { agreement }: Step): boolean =>
  allocations.some(
    ({ paymentEntry, creditFromId }) =>
      creditFromId === null && paymentEntry.createdAt > agreement.createdAt,
  );

/** How many agreements stay: up to the one wanted, or the ones a new one goes on top of. */
function standing(item: SettlementItem, wanted: LedgerCharge): number {
  const steps = stepsOf(item.agreements);
  const { extended, due } = wanted;
  if (!extended) return 0;
  const reached = steps.findLastIndex((step) => isAt(step, wanted));
  if (reached !== -1) return reached + 1;
  const last = steps.findLast(({ on }) => on <= extended.on);
  if (!last) return 0;
  const until = steps.indexOf(last) + 1;
  const goesOnTop =
    last.on < extended.on ||
    (receivedAfter(item, last) && due >= last.due && (extended.forgiven ?? 0) >= last.forgiven);
  // Two of one day are one, unless money came in between.
  return goesOnTop ? until : steps.findIndex(({ on }) => on === last.on);
}

const dueAfter = ({ newDueDate, previousDueDate }: Agreement): number =>
  +(newDueDate ?? previousDueDate);

/** The agreement an undone one was made on top of: it stood until then, or still does. */
const wasUnder = (row: Agreement, top: Agreement): boolean =>
  row.createdAt < top.createdAt &&
  row.effectiveDate <= top.effectiveDate &&
  dueAfter(row) === +top.previousDueDate &&
  (row.deletedAt === null || (top.deletedAt !== null && row.deletedAt >= top.deletedAt));

/**
 * Going back to an agreement that was undone means going back to all it stood on: the first due
 * date and each one after it, which the charge itself no longer tells.
 */
async function agreedThen(
  { database, reverting }: LedgerContext,
  wanted: LedgerCharge,
): Promise<Agreement[] | null> {
  if (!reverting || !wanted.extended) return null;
  const known = await database.installmentAgreement.findMany({
    where: { installmentId: wanted.id, deletedAt: {} },
    orderBy: { createdAt: "desc" },
  });
  for (const top of known) {
    const chain = [top];
    for (const row of known) if (wasUnder(row, chain[0]!)) chain.unshift(row);
    if (isAt(stepsOf(chain).at(-1)!, wanted)) return chain;
  }
  return null;
}

/** How many of the agreements in force are the first ones of those. */
function inCommon(item: SettlementItem, chain: Agreement[]): number {
  const steps = stepsOf(item.agreements);
  const other = steps.findIndex(({ agreement }, index) => agreement.id !== chain[index]?.id);
  return other === -1 ? steps.length : other;
}

async function readItem({ database }: LedgerContext, id: string): Promise<SettlementItem> {
  const [item] = await loadSettlementItems(database, [id]);
  if (!item) throw badRequest("Uma das cobranças não está mais disponível. Atualize a página.");
  return item;
}

const sameAgreement = ({ now, wanted }: Change): boolean => {
  const [left, right] = [now.extended, wanted.extended];
  if (!left || !right) return left === right;
  return (
    now.due === wanted.due && left.on === right.on && (left.forgiven ?? 0) === (right.forgiven ?? 0)
  );
};

/**
 * Undoes the agreements that are not wanted any more, the newest first, each bringing back the
 * date and the charges it replaced. Returns the due date the charge has then.
 */
export async function takeAgreementsBack(context: LedgerContext, change: Change): Promise<string> {
  const { now, wanted } = change;
  if (!now.extended || sameAgreement(change)) return now.due;
  const { database, actor, now: clock, text } = context;
  const item = await readItem(context, now.id);
  const chain = await agreedThen(context, wanted);
  const kept = chain ? inCommon(item, chain) : standing(item, wanted);
  const gone = stepsOf(item.agreements).slice(kept).toReversed();
  for (const { agreement } of gone)
    await undoTreatment({
      database,
      actor,
      now: clock,
      values: { agreementId: agreement.id, reason: text },
    });
  return toDateOnlyString(gone.at(-1)?.agreement.previousDueDate ?? item.dueDate);
}

const NOON = "T15:00:00Z";
function assertDates(
  { now, wanted }: Change,
  { extended, today }: { extended: Extended; today: string },
): void {
  const title = chargeTitle(now);
  if (extended.on > today)
    throw badRequest(`${title}: o prazo não pode ser dado numa data futura.`);
  if (wanted.due !== now.due && wanted.due <= extended.on)
    throw badRequest(
      `${title}: o prazo novo precisa ser depois de ${dateBR(extended.on)}, o dia em que foi dado.`,
    );
}

type Agreed = { on: string; due: string; reductionCents: number };
/** Late fee and interest until that day are written down, and what was given up comes off them. */
async function agree(
  context: LedgerContext,
  { id, title, ...agreed }: Agreed & { id: string; title: string },
): Promise<void> {
  const { database, actor, now: clock, text, today } = context;
  const { on, reductionCents } = agreed;
  const item = await readItem(context, id);
  const due = toDateOnlyString(item.dueDate);
  const quote = quoteSettlement(settlementKnownOn(settlementHistory(item), on));
  const chargesCents = quote.outstandingChargesCents;
  if (reductionCents > chargesCents)
    throw badRequest(
      `${title}: a multa e os juros em aberto são ${moneyBRL(chargesCents)}, menos do que o valor perdoado.`,
    );
  await persistTreatmentLine(
    {
      database,
      actor,
      now: on === today ? clock : new Date(`${on}${NOON}`),
      values: { commandId: randomUUID(), reason: text },
    },
    {
      today: on,
      fingerprint: "student-ledger",
      line: {
        installmentId: id,
        previousDueDate: due,
        newDueDate: agreed.due === due ? null : agreed.due,
        chargesCents,
        reductionCents,
        lateFeeCents: 0,
        balanceCents: quote.balanceCents + quote.newInterestCents,
        newInterestCents: quote.newInterestCents,
        // What the ledger charges of it is already in the charges.
        lateFeeCents: 0,
      },
    },
  );
  await reconcileLaterFacts(database, { installmentIds: [id], staffUserId: actor.id });
}

/** The same agreements again, one by one, over the date and the receipts there were before them. */
async function agreeAgain(
  context: LedgerContext,
  { wanted, chain }: { wanted: LedgerCharge; chain: Agreement[] },
): Promise<void> {
  const { database, actor } = context;
  const { id } = wanted;
  const item = await readItem(context, id);
  const kept = inCommon(item, chain);
  const [first] = chain;
  if (kept === 0 && first) {
    await database.installment.update({
      where: { id },
      data: { dueDate: first.previousDueDate, updatedById: actor.id },
    });
    if (item.allocations.length > 0) await replayReceipts(context, { ids: [id], isRedated: false });
  }
  for (const row of chain.slice(kept))
    await agree(context, {
      id,
      title: chargeTitle(wanted),
      on: toDateOnlyString(row.effectiveDate),
      due: toDateOnlyString(row.newDueDate ?? row.previousDueDate),
      reductionCents: row.reductionCents,
    });
}

/** More time or charges given up, once the amount and the terms are the wanted ones. */
export async function giveAgreement(context: LedgerContext, change: Change): Promise<void> {
  const { now, wanted } = change;
  const { extended } = wanted;
  if (!extended || sameAgreement(change)) return;
  const item = await readItem(context, now.id);
  const last = stepsOf(item.agreements).at(-1);
  if (last && isAt(last, wanted)) return;
  const chain = await agreedThen(context, wanted);
  if (chain) return agreeAgain(context, { wanted, chain });
  assertDates(change, { extended, today: context.today });
  const { on, forgiven = 0 } = extended;
  await agree(context, {
    id: now.id,
    title: chargeTitle(now),
    on,
    due: wanted.due,
    reductionCents: forgiven - (last?.on === on ? last.forgiven : 0),
  });
}
