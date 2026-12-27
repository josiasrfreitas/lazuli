import { randomUUID } from "node:crypto";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { reconcileLaterFacts } from "./settlement-corrections.js";
import { loadSettlementItems, type SettlementItem } from "./settlement-data.js";
import { settlementHistory } from "./settlement-history.js";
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

function stepsOf({ agreements }: SettlementItem): Step[] {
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
  const steps = stepsOf(item);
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
  const gone = stepsOf(item).slice(standing(item, wanted)).toReversed();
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
function assertDates({ now, wanted, today }: Change & { today: string }, extended: Extended): void {
  const title = chargeTitle(now);
  if (extended.on > today)
    throw badRequest(`${title}: o prazo não pode ser dado numa data futura.`);
  if (wanted.due !== now.due && wanted.due <= extended.on)
    throw badRequest(
      `${title}: o prazo novo precisa ser depois de ${dateBR(extended.on)}, o dia em que foi dado.`,
    );
}

/** Late fee and interest until that day are written down, and what was given up comes off them. */
async function agree(
  context: LedgerContext,
  { item, change, extended }: { item: SettlementItem; change: Change; extended: Extended },
): Promise<void> {
  const { database, actor, now: clock, text, today } = context;
  const { on, forgiven = 0 } = extended;
  const due = toDateOnlyString(item.dueDate);
  const quote = quoteSettlement(settlementKnownOn(settlementHistory(item), on));
  const chargesCents = quote.outstandingChargesCents;
  if (forgiven > chargesCents)
    throw badRequest(
      `${chargeTitle(change.now)}: a multa e os juros em aberto são ${moneyBRL(chargesCents)}, menos do que o valor perdoado.`,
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
        installmentId: item.id,
        previousDueDate: due,
        newDueDate: change.wanted.due === due ? null : change.wanted.due,
        chargesCents,
        reductionCents: forgiven,
        balanceCents: quote.balanceCents + quote.newInterestCents,
        newInterestCents: quote.newInterestCents,
      },
    },
  );
  await reconcileLaterFacts(database, { installmentIds: [item.id], staffUserId: actor.id });
}

/** More time or charges given up, once the amount and the terms are the wanted ones. */
export async function giveAgreement(context: LedgerContext, change: Change): Promise<void> {
  const { now, wanted } = change;
  const { extended } = wanted;
  if (!extended || sameAgreement(change)) return;
  const item = await readItem(context, now.id);
  const last = stepsOf(item).at(-1);
  if (last && isAt(last, wanted)) return;
  assertDates({ ...change, today: context.today }, extended);
  await agree(context, { item, change, extended });
}
