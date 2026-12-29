import { cardFeeQuote, fitReceipt, type ReceiptChoice } from "@lazuli/domain";
import type { ManualCharges, PaymentCardFee } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import { persistPayment, type PaymentAllocationInput } from "./payment-store.js";
import { loadSettlementItems, settlementLine, type SettlementItem } from "./settlement-data.js";
import { persistSettlementAdjustments } from "./settlement-write.js";
import {
  assertNewReceipts,
  receiptKey,
  receiptOrigins,
  type ReceiptOrigin,
} from "./student-ledger-cancel.js";
import { chosenReceipt, type ChosenReceipt } from "./student-ledger-choice.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import { chargeTitle } from "./student-ledger-facts.js";
import {
  missingTargets,
  postingOf,
  shareAmong,
  type ReceiptPosting,
  type Target,
} from "./student-ledger-funding.js";
import { linkOf, type ChargeLink } from "./student-ledger-registration.js";
import { chargeTimeline } from "./student-ledger-timeline.js";
import { NO_METHOD } from "./student-ledger-query.js";
import { toDateOnly, toDateOnlyString } from "./shared.js";

type Entry = ReceiptPosting & {
  /** Recorded as staff would do it; absent for several receipts entered at once. */
  chosen: ChosenReceipt | null;
  chargeId: string;
  title: string;
  due: string;
  studentId: string;
  payerId: string;
  origin: ReceiptOrigin | undefined;
};
type Group = {
  key: string;
  on: string;
  method: string;
  payerId: string;
  entries: Entry[];
  asked: LedgerContext["payments"][number] | undefined;
  origin: ReceiptOrigin | undefined;
};

type Posted = ReceiptPosting & Pick<Entry, "chosen">;
function chosenEntry(plan: ChargePlan, now: Date): Posted | null {
  const chosen = chosenReceipt(plan, now);
  const targets = missingTargets(plan.targets, plan.sent);
  if (!chosen || !targets) return null;
  const { receipt, own, forgiven } = chosen;
  const none = { punctual: 0, lateFee: 0, interest: 0, waived: 0 };
  return { receipt, own, forgiven, ...none, targets, chosen };
}

/** A receipt whose decision is known; only what it leaves owed is still to be found. */
function decidedEntry(
  { timeline }: ChargePlan,
  { row, clock }: { row: NonNullable<ChargePlan["posted"]>[number]; clock: Date },
): Posted {
  const { receipt, own, choice, targets, writtenOff } = row;
  const { priced } =
    writtenOff && timeline
      ? fitReceipt({
          history: timeline,
          date: receipt.on,
          amountCents: own,
          choice,
          recordedAt: clock.toISOString(),
        })
      : { priced: null };
  const forgiven = Math.max(0, priced?.quote.remainingCents ?? 0);
  const none = { punctual: 0, lateFee: 0, interest: 0, waived: 0 };
  return { receipt, own, forgiven, ...none, targets, chosen: { receipt, own, choice, forgiven } };
}

function entriesOf(plan: ChargePlan, clock: Date): Posted[] {
  const { now, wanted } = plan;
  if (!now || !wanted) return [];
  if (plan.posted) return plan.posted.map((row) => decidedEntry(plan, { row, clock }));
  const single = chosenEntry(plan, clock);
  if (single) return [single];
  const known = new Set(now.receipts.map(({ id }) => id));
  const fresh = wanted.receipts
    .filter(({ id }) => !known.has(id))
    .toSorted((left, right) => left.on.localeCompare(right.on));
  if (fresh.length === 0) return [];
  const posting = postingOf({ now, wanted }, { sent: plan.sent, wanted: plan.targets });
  if (!posting)
    throw badRequest(`${chargeTitle(wanted)}: o que já foi recebido não cabe na divisão enviada.`);
  return shareAmong(fresh, posting).map((row) => ({ ...row, chosen: null }));
}

const targetsOf = ({ chargeId, own, targets }: Entry): string[] => [
  ...(own > 0 ? [chargeId] : []),
  ...targets.filter(({ kind }) => kind === "charge").map(({ id }) => id),
];

function groupKey(entry: Entry, context: LedgerContext): string {
  const { receipt, payerId, origin } = entry;
  const asked = context.payments.find(({ receiptIds }) => receiptIds.includes(receipt.id));
  if (asked) return `asked:${asked.id}`;
  return [origin?.id ?? "new", payerId, receipt.on, receipt.method ?? NO_METHOD].join("|");
}

/** Receipts of one payment. A payment holds one amount per charge, so a repeated one goes apart. */
function groupEntries(entries: Entry[], context: LedgerContext): Group[] {
  const groups: Group[] = [];
  for (const entry of entries) {
    const key = groupKey(entry, context);
    const taken = new Set(targetsOf(entry));
    const { receipt, payerId, origin } = entry;
    const method = receipt.method ?? NO_METHOD;
    const same = groups.filter((group) => group.key === key);
    if (
      same.some(
        (group) => group.on !== receipt.on || group.method !== method || group.payerId !== payerId,
      )
    )
      throw badRequest("Um pagamento tem uma data, uma forma e um pagador só.");
    const open = same.find(
      ({ entries: rows }) => !rows.some((row) => targetsOf(row).some((id) => taken.has(id))),
    );
    if (open) open.entries.push(entry);
    else
      groups.push({
        key,
        on: receipt.on,
        method,
        payerId,
        entries: [entry],
        asked: context.payments.find(({ id }) => key === `asked:${id}`),
        origin,
      });
  }
  return groups.toSorted((left, right) => left.on.localeCompare(right.on));
}

function payerOf(item: SettlementItem): string {
  return item.order.contract?.payerId ?? item.order.payerId ?? "";
}

async function writeOff(
  { database, actor }: LedgerContext,
  { chargeId, forgiven, receipt }: Entry,
): Promise<void> {
  if (forgiven <= 0) return;
  await database.installmentAdjustment.create({
    data: {
      installmentId: chargeId,
      type: "DISCOUNT",
      role: "RECEIPT_WRITE_OFF",
      amountCents: -forgiven,
      title: receipt.forgivenTitle ?? null,
      reason: "Diferença perdoada no recebimento",
      effectiveDate: toDateOnly(receipt.on),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
}

/** The same line, with the same entries, that a payment registered by itself has. */
async function writeChosen(
  { database, actor, now }: LedgerContext,
  { entry, choice }: { entry: Entry; choice: ReceiptChoice },
): Promise<ManualCharges> {
  const { receipt, own: amountCents } = entry;
  const [item] = await loadSettlementItems(database, [entry.chargeId]);
  if (!item) throw badRequest(`${entry.title}: não está mais disponível.`);
  const { lateFeeCents, interestCents, grantsPunctuality, forgivesCharges } = choice;
  const charges: ManualCharges = {
    ...(lateFeeCents && { lateFeeCents }),
    ...(interestCents !== undefined && { interestCents }),
    ...(grantsPunctuality && { grantPunctualityDiscount: true }),
    ...(forgivesCharges && { forgiveCharges: true }),
  };
  const line = settlementLine({ item, date: receipt.on, now, amountCents, charges });
  await persistSettlementAdjustments({
    database,
    staffUserId: actor.id,
    date: receipt.on,
    lines: [line],
  });
  return charges;
}

/** Late fee, interest, discounts and forgiveness of one receipt, all as they were previewed. */
async function writeSettlement(context: LedgerContext, entry: Entry): Promise<ManualCharges> {
  const charges = await (entry.chosen
    ? writeChosen(context, { entry, choice: entry.chosen.choice })
    : writeShared(context, entry));
  // What is given up is what the money leaves, so it is written after the money finds its price.
  await writeOff(context, entry);
  return charges;
}

async function writeShared(context: LedgerContext, entry: Entry): Promise<ManualCharges> {
  const { database, actor, now } = context;
  const { receipt, lateFee, interest, punctual, waived } = entry;
  const [item] = await loadSettlementItems(database, [entry.chargeId]);
  if (!item) throw badRequest(`${entry.title}: não está mais disponível.`);
  const quoted = settlementLine({ item, date: receipt.on, now });
  const contractual = quoted.chargeBasis?.contractInterestCents ?? 0;
  const granted = punctual > 0 && receipt.on > entry.due;
  const typed: ManualCharges = {
    lateFeeCents: lateFee,
    // The amount previewed wins over the server's when they differ by a rounded cent.
    ...(interest !== contractual && { interestCents: interest }),
  };
  const line = settlementLine({ item, date: receipt.on, now, charges: typed });
  const { later: _later, ...own } = line;
  await persistSettlementAdjustments({
    database,
    staffUserId: actor.id,
    date: receipt.on,
    lines: [
      {
        ...own,
        quote: { ...line.quote, discountCents: punctual },
        forgivenChargesCents: waived,
        ...(granted && { punctualityGranted: true as const }),
      },
    ],
  });
  return {
    ...typed,
    ...(granted && { grantPunctualityDiscount: true }),
    ...(waived > 0 && { forgiveCharges: true }),
  };
}

async function holdingFor(
  context: LedgerContext,
  { entry, target, link }: { entry: Entry; target: Target; link: ChargeLink | null },
): Promise<string> {
  const { database, actor } = context;
  const due = toDateOnly(entry.receipt.on);
  const by = { createdById: actor.id, updatedById: actor.id };
  const { id } = await database.order.create({
    data: {
      kind: "OTHER",
      description: "Valor recebido a mais",
      ...(link?.contractId
        ? { contractId: link.contractId }
        : {
            payerId: entry.payerId,
            registrationId: link?.registrationId ?? null,
            beneficiaries: { create: { studentId: entry.studentId, ...by } },
          }),
      principalAmountCents: target.cents,
      startDate: due,
      firstDueDate: due,
      dueDay: due.getUTCDate(),
      installmentCount: 1,
      ...by,
    },
    select: { id: true },
  });
  const held = await database.installment.create({
    data: {
      orderId: id,
      sequenceNumber: 1,
      amountCents: target.cents,
      dueDate: due,
      excessOfId: entry.chargeId,
      ...by,
    },
    select: { id: true },
  });
  return held.id;
}

async function allocationsOf(
  context: LedgerContext,
  entry: Entry,
): Promise<PaymentAllocationInput[]> {
  const { receipt, own, chargeId } = entry;
  const rows: PaymentAllocationInput[] = [];
  if (own > 0)
    rows.push({
      installmentId: chargeId,
      amountCents: own,
      receiptId: receipt.id,
      charges: await writeSettlement(context, entry),
    });
  for (const target of entry.targets) {
    const link = target.kind === "enrollment" ? await linkOf(context, target.id) : null;
    const installmentId =
      target.kind === "charge" ? target.id : await holdingFor(context, { entry, target, link });
    rows.push({
      installmentId,
      amountCents: target.cents,
      receiptId: receipt.id,
      creditFromId: chargeId,
    });
  }
  return rows;
}

function feeTerms({ asked, origin }: Group): {
  pct: number | undefined;
  bearer: PaymentCardFee["bearer"] | null | undefined;
} {
  if (asked?.card) return { pct: asked.card.feePct, bearer: asked.card.bearer };
  return { pct: origin?.cardFeePct?.toNumber(), bearer: origin?.cardFeeBearer };
}

/** The fee of the books in this payment, at the rate typed or the one it had before. */
async function cardFeeOf(
  { database }: LedgerContext,
  { group, rows }: { group: Group; rows: PaymentAllocationInput[] },
): Promise<PaymentCardFee | undefined> {
  const { pct, bearer } = feeTerms(group);
  if (pct === undefined || !bearer) return undefined;
  const books = await database.installment.findMany({
    where: { id: { in: rows.map((row) => row.installmentId) }, order: { kind: "MATERIAL" } },
    select: { id: true },
  });
  const known = new Set(books.map(({ id }) => id));
  const priceCents = rows
    .filter((row) => known.has(row.installmentId))
    .reduce((sum, row) => sum + row.amountCents, 0);
  if (priceCents === 0) return undefined;
  const { feeCents } = cardFeeQuote({ priceCents, cardFeePct: pct, bearer });
  return { pct, bearer, feeCents };
}

type PaymentValues = Parameters<typeof persistPayment>[0]["values"];
/** What the payment keeps from the one it corrects. */
const keptOf = ({
  origin,
}: Group): Pick<PaymentValues, "note" | "externalReference" | "thirdPartyName"> =>
  origin
    ? {
        note: origin.note,
        externalReference: origin.externalReference,
        thirdPartyName: origin.thirdPartyName,
      }
    : {};
/** A corrected payment keeps the proofs of the first one it came from. */
const proofsOf = ({ origin }: Group): string | undefined => origin?.groupId ?? origin?.id;
/** What was said about the payment when it was typed. */
const askedOf = ({ asked, origin }: Group): Partial<PaymentValues> => ({
  externalInstallments: asked?.card?.installments ?? origin?.externalInstallments,
  ...(asked && { thirdPartyName: asked.thirdPartyName }),
});

async function writeGroup(
  context: LedgerContext,
  { group, first }: { group: Group; first: string | undefined },
): Promise<string> {
  const { database, actor } = context;
  const { asked, origin } = group;
  const rows: PaymentAllocationInput[] = [];
  for (const entry of group.entries) rows.push(...(await allocationsOf(context, entry)));
  const { paymentEntry } = await persistPayment({
    database,
    staffUserId: actor.id,
    allocationRows: rows,
    values: {
      id: first ? undefined : asked?.id,
      groupId: first ?? proofsOf(group),
      keepsMethod: group.method === NO_METHOD || origin?.method === group.method ? true : undefined,
      payerId: group.payerId,
      date: toDateOnly(group.on),
      method: group.method,
      amountCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
      cardFee: await cardFeeOf(context, { group, rows }),
      ...keptOf(group),
      ...askedOf(group),
    },
  });
  return paymentEntry.id;
}

/** Money somebody hands over now is one person's, also when it is split among students. */
function assertOnePayer({ onePayer }: LedgerContext, entries: Entry[]): void {
  const payers = new Set(entries.filter(({ origin }) => !origin).map(({ payerId }) => payerId));
  if (onePayer && payers.size > 1)
    throw badRequest(
      "As cobranças escolhidas têm pagadores diferentes. Nada foi salvo; registre um recebimento para cada pagador.",
    );
}

/** Enters what is missing of every charge, the oldest day first, one payment at a time. */
export async function enterReceipts(context: LedgerContext, plans: ChargePlan[]): Promise<void> {
  const { database } = context;
  const items = await loadSettlementItems(
    database,
    plans.filter(({ now, wanted }) => now && wanted).map(({ id }) => id),
  );
  const timelines = new Map(items.map((item) => [item.id, chargeTimeline(item)]));
  const pending = plans.map((plan) => ({
    plan,
    // Read again: its date and its terms may have changed in this same save.
    rows: entriesOf({ ...plan, timeline: timelines.get(plan.id) }, context.now),
  }));
  const paid = pending.filter(({ rows }) => rows.length > 0);
  if (paid.length === 0) return;
  const receipts = paid.flatMap(({ plan, rows }) =>
    rows.map(({ receipt }) => ({ chargeId: plan.id, receiptId: receipt.id })),
  );
  await assertNewReceipts(database, receipts);
  const origins = await receiptOrigins(database, receipts);
  const entries = paid.flatMap(({ plan, rows }) => {
    const item = items.find(({ id }) => id === plan.id);
    if (!item) throw badRequest("Uma das cobranças não está mais disponível.");
    return rows.map((row) => ({
      ...row,
      chargeId: plan.id,
      title: chargeTitle(plan.wanted!),
      due: toDateOnlyString(item.dueDate),
      studentId: plan.studentId,
      payerId: payerOf(item),
      origin: origins.get(receiptKey({ chargeId: plan.id, receiptId: row.receipt.id })),
    }));
  });
  assertOnePayer(context, entries);
  const firsts = new Map<string, string>();
  for (const group of groupEntries(entries, context)) {
    const id = await writeGroup(context, { group, first: firsts.get(group.key) });
    if (!firsts.has(group.key)) firsts.set(group.key, id);
  }
}
