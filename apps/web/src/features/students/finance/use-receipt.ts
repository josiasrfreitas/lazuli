"use client";
import { useState } from "react";
import { formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  agreeableInterest,
  byDate,
  chargeStatus,
  creditShares,
  enrollmentOf,
  hasReceipt,
  isWeekendDelay,
  openTuition,
  overdueReached,
  readReceipt,
  receiptRefusal,
  receivableOn,
  surplusOf,
  surplusTargets,
  termsAt,
  withAllFreeCredit,
  withReceipt,
  withSpreadReceipt,
  withoutLastReceipt,
  type Charge,
  type Expected,
  type LedgerFacts,
  type Spread,
} from "@lazuli/domain/student-ledger";
import type { PayerOpenCharge } from "@lazuli/validators";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { destinationWords } from "./destinations";
import { lastOfVisit, receiptKey, useKept } from "./kept";
import {
  NO_FACTS,
  cardTerms,
  paymentFacts,
  type FactsTyped,
  type ProofRead,
} from "./payment-facts";
import { usePayerCharges } from "./payer-charges";
import type { PanelAnswer } from "./reading";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import type { LedgerExtras } from "./use-ledger-saving";

const USUAL_METHOD = "PIX";
export type Named = { id: "fees" | "base" | "on-time"; label: string; cents: number };
export type ReceiptForm = ReturnType<typeof useReceipt>;
type Part = "fee" | "interest";
const FIRST_TARGET = 2;
const NONE: string[] = [];
type Typed = {
  on: string;
  /** Counts only once `touched`; until then the amount is the one expected for the day. */
  amount: number | null;
  touched: boolean;
  method: string | null;
  /** Late fee and interest typed while the amount follows them; null is what was agreed. */
  fee: number | null;
  interest: number | null;
  /** The amount was typed and rules: one of the two takes from the other. */
  split: { of: Part; cents: number } | null;
  /** The amount with fees was chosen, so there is something to preview. */
  fees: boolean;
  picked: PanelAnswer | null;
  /** Null while the person leaves it to the overdue ones. */
  elsewhere: readonly string[] | null;
  withoutFees: boolean;
  agree: boolean;
  withLate: boolean;
  onTime: boolean;
  withCredit: boolean;
} & FactsTyped;
const WITH_FEES = {
  touched: false,
  amount: null,
  split: null,
  picked: null,
  withoutFees: false,
  fees: true,
} satisfies Partial<Typed>;
/** The amounts that make sense for that day, so nobody has to do the math. */
function likely(
  { base, punctual, total }: Expected,
  { withFees, typed, rest }: { withFees: number; typed: boolean; rest: boolean },
): Named[] {
  const list: Named[] = [];
  const fees = typed || total > base;
  if (fees) list.push({ id: "fees", label: copyPt.ledgerWithFees, cents: withFees });
  list.push({
    id: "base",
    // What is left after another receipt is not the full amount.
    label: fees
      ? copyPt.ledgerWithoutFees
      : rest
        ? copyPt.ledgerWithoutDiscount
        : copyPt.ledgerFullAmount,
    cents: base,
  });
  if (punctual > 0)
    list.push({ id: "on-time", label: copyPt.ledgerWithDiscount, cents: base - punctual });
  return list.length > 1 ? list : [];
}
/** The same money on several charges is one payment, whoever the students are. */
function extrasOf(input: {
  spread: Spread<LedgerFacts> | null;
  facts: ReturnType<typeof paymentFacts>;
  proof: File | null;
  id: string;
  /** A correction says again who made the Pix, even to say that it was nobody else. */
  again: boolean;
  parts: readonly { chargeId: string; receiptId: string }[];
  rows: readonly PayerOpenCharge[];
  newId: (index: number) => string;
}): LedgerExtras | undefined {
  const { spread, facts, proof, id, again, parts, rows, newId } = input;
  if (!spread && !facts && !proof && !again) return undefined;
  const { others = [], shares = [] } = spread ?? {};
  const used = parts.filter(({ chargeId }) => shares.some(({ charge }) => charge.id === chargeId));
  const receiptIds = [id, ...used.map(({ receiptId }) => receiptId)];
  const paymentId = newId(FIRST_TARGET + parts.length);
  const sent = others.flatMap(({ id: chargeId, receipts, settled }) => {
    const version = rows.find(({ charge }) => charge.id === chargeId)?.version;
    const receipt = receipts.find((row) => receiptIds.includes(row.id));
    return version && receipt && settled ? [{ chargeId, version, receipt, settled }] : [];
  });
  return {
    payments: [{ id: paymentId, receiptIds, ...facts }],
    ...(spread && { others: sent }),
    ...(proof && { proof: { paymentId, file: proof } }),
  };
}
/** The late fee and the interest that came with the receipt being corrected, when it had them. */
function feesOf(before: LedgerFacts, saved: Charge): Pick<Typed, Part> | null {
  const charge = before.charges.find(({ id }) => id === saved.id);
  const last = saved.receipts.at(-1);
  if (!charge || !last || !saved.settled) return null;
  const fee = saved.settled.lateFee - (charge.settled?.lateFee ?? 0);
  const interest = saved.settled.interest - (charge.settled?.interest ?? 0);
  const { base } = receivableOn(accountOf(before, charge), last.on).expected;
  return fee + interest > 0 && last.cents === base + fee + interest ? { fee, interest } : null;
}
/** What came in, and what it means: the whole state of the panel. */
export function useReceipt(saved: Charge, editing: boolean) {
  const ledger = useLedger();
  const { today } = useStore();
  const newId = useNewIds();
  const payer = usePayerCharges();
  // Correcting a payment is registering it again, starting from what is written.
  const read = editing ? withoutLastReceipt(ledger, saved.id) : ledger;
  const last = editing ? saved.receipts.at(-1) : undefined;
  const { details, methods } = ledger;
  const planned = details.planned[saved.id];
  const visit = lastOfVisit(ledger.studentId);
  const returned = accountOf(ledger, saved).history.refunds.length > 0;
  const usual =
    [planned?.method, visit?.method, USUAL_METHOD].find((code) =>
      methods.some((row) => row.code === code),
    ) ?? null;
  const [dayPending, setDayPending] = useState(false);
  const had = editing ? feesOf(read, saved) : null;
  const first: Typed = {
    // What was given back is received again now; the day of the money that went back is over.
    on: last?.on ?? (returned ? null : visit?.on) ?? today,
    amount: last?.cents ?? null,
    touched: editing && !had,
    method: last ? last.method : usual,
    fee: had?.fee ?? null,
    interest: had?.interest ?? null,
    split: null,
    fees: had !== null,
    picked: null,
    elsewhere: null,
    withoutFees: false,
    agree: false,
    withLate: false,
    onTime: !had,
    withCredit: false,
    ...NO_FACTS,
    thirdParty: details.payments[last?.id ?? ""]?.thirdPartyName ?? null,
  };
  const {
    value: stored,
    set,
    resumed,
    changed,
    restart,
    forget,
  } = useKept(
    {
      owner: ledger.studentId,
      key: editing ? `fix:${saved.id}` : receiptKey(saved.id),
      seen: [saved.receipts, saved.credits, saved.cents, saved.due, saved.own],
    },
    first,
  );
  // A file does not survive the page: after a reload only the rest of what was typed is back.
  const value = {
    ...stored,
    proof: stored.proof?.file instanceof File || stored.proof?.error ? stored.proof : null,
  };
  const { on, touched, method, split, picked, agree, withLate, onTime } = value;
  const credited = withAllFreeCredit(read, { to: saved.id, today });
  const credit = editing ? 0 : credited.used;
  const usesCredit = value.withCredit && credit > 0;
  const base = usesCredit ? credited.ledger : read;
  const charge: Charge = base.charges.find(({ id }) => id === saved.id) ?? saved;
  const enrollment = enrollmentOf(charge, base.enrollments);

  const weekend = isWeekendDelay(charge.due, on);
  // The money keeps its real day; only the account is made as if it were the due date.
  const { expected, refusal: dayRefusal } = receivableOn(
    accountOf(base, charge),
    weekend && onTime ? charge.due : on,
  );
  // On time there is no late fee to speak of; what was typed waits for a day that has it.
  const charged = expected.late || expected.lateFee + expected.interest > 0;
  const typedFees = charged && (value.fee !== null || value.interest !== null);
  const fee = value.fee ?? expected.lateFee;
  const withFees = typedFees
    ? expected.base + fee + (value.interest ?? expected.interest)
    : expected.total;
  const names = likely(expected, { withFees, typed: typedFees, rest: hasReceipt(charge) });
  // Whoever chose the amount with fees changes it by them; whoever typed an amount rules them.
  const follows = !touched && names[0]?.id === "fees";
  const cents = touched ? value.amount : withFees;
  const withoutFees = value.withoutFees && touched && cents !== expected.total;
  const above = Math.max(0, (cents ?? 0) - expected.base);
  const over = split !== null && touched && above > 0 && split.cents > above;
  const splitFee = split && (split.of === "fee" ? split.cents : Math.max(0, above - split.cents));
  const reading = readReceipt({
    expected,
    received: cents ?? 0,
    typedFee: follows ? fee : splitFee,
    withoutFees,
  });
  const matched = follows || names.some((name) => name.cents === cents);
  const surplus = !follows && reading.extra > 0 ? surplusOf(expected, cents ?? 0, withoutFees) : 0;
  const targets =
    surplus > 0
      ? surplusTargets(base, { except: charge.id, on, surplus, outside: payer.books })
      : [];
  // Nobody pays ahead while something is late. A little above a late charge is its own late fee.
  const overdue =
    !follows && (reading.case === "above" || reading.ask)
      ? overdueReached(base, { except: charge.id, on, today, surplus })
      : NONE;
  const answers: PanelAnswer[] = [...reading.answers];
  if (overdue.length > 0) answers.unshift("elsewhere");
  else if (targets.length > 0) answers.push("elsewhere");
  // With the fees of the agreement there is nothing to choose, whatever was before.
  const chosen = reading.case === "late-agreed" ? undefined : answers.find((id) => id === picked);
  const asks = reading.ask && !follows;
  const usualAnswer = asks && overdue.length === 0 ? null : (answers[0] ?? null);
  const answer = follows && reading.extra > 0 ? "fee" : (chosen ?? usualAnswer);
  const wanted = value.elsewhere ?? overdue;
  const taking = byDate(targets.map((target) => target.charge)).filter(({ id }) =>
    wanted.includes(id),
  );
  const agreed = enrollment ? termsAt(enrollment, charge.due) : null;
  const monthly = agreeableInterest(reading.interest, expected.days, charge.cents);
  const newTerms =
    enrollment !== undefined &&
    charge.kind === "TUITION" &&
    !charge.extended &&
    answer === "fee" &&
    reading.lateFee + monthly > 0 &&
    (reading.lateFee !== (agreed?.lateFee ?? 0) || reading.interest !== expected.interest);
  const oldestLate = enrollment
    ? openTuition(base.charges, enrollment.id).find(
        (row) => row.id !== charge.id && row.due < today,
      )
    : undefined;
  // A correction that changes no money is not a save, so it cannot change these either.
  const factsOpen =
    !editing || on !== last?.on || method !== last.method || (cents ?? 0) !== last.cents;
  // The books keep late fee and interest as one sum, so another division alone would not be saved.
  const onlySplit =
    editing && !factsOpen && had !== null && reading.extra > 0 && reading.lateFee !== had.fee;
  // Money of a day that has not come yet is not accepted, so nothing is previewed for it.
  const filled = cents !== null && cents > 0 && on !== "" && on <= today;
  // The credit alone may be all there is to register.
  const onlyCredit = usesCredit && !cents;
  const undecided =
    (asks && answer === null) ||
    (over && answer === "fee") ||
    onlySplit ||
    (answer === "elsewhere" && taking.length === 0);
  const money = {
    // A corrected receipt is still the same one, with its proofs and its history.
    id: last?.id ?? newId(0),
    on,
    cents: cents ?? 0,
    method,
    expected,
    apart: { id: newId(1), description: formatMessage(copyPt.ledgerFeesOf, date(charge.due)) },
  };
  const parts = taking.map(({ id: chargeId }, index) => ({
    chargeId,
    receiptId: newId(FIRST_TARGET + index),
  }));
  const spread =
    filled && answer === "elsewhere"
      ? withSpreadReceipt(base, charge, {
          ...money,
          withoutFees,
          targets: parts,
          outside: payer.books,
        })
      : null;
  const shares = spread?.shares ?? [];
  const elsewhereCents = shares.reduce((sum, share) => sum + share.cents, 0);
  const paidParts = [{ charge, cents: Math.max(0, (cents ?? 0) - elsewhereCents) }, ...shares];
  const byCard = methods.some(({ code, credit }) => code === method && credit);
  const card =
    byCard && factsOpen
      ? cardTerms(value, { planned, cardFees: ledger.cardFees, parts: paidParts })
      : null;
  const facts = factsOpen
    ? paymentFacts({ thirdParty: method === USUAL_METHOD ? value.thirdParty : null }, card)
    : null;
  const noFee = card?.fee != null && !card.fee.command;
  const receipt = {
    ...money,
    reading,
    answer: answer === "elsewhere" ? null : answer,
    agreeFrom: agree && newTerms ? ((withLate ? oldestLate?.due : null) ?? today) : null,
  };
  const refusal =
    (touched ? null : dayRefusal) ??
    (filled && !undecided && answer !== "elsewhere" ? receiptRefusal(base, charge, receipt) : null);
  const direct = filled && answer !== "elsewhere" ? withReceipt(base, charge, receipt) : null;
  const next = refusal ? null : (spread?.ledger ?? direct ?? (onlyCredit ? base : null));
  // Only looking at a charge must not make it look paid.
  const looking =
    !touched &&
    value.elsewhere === null &&
    on === first.on &&
    method === usual &&
    !value.fees &&
    value.fee === null &&
    value.interest === null &&
    picked === null &&
    !agree &&
    !usesCredit;
  useProposal(looking || undecided ? null : next);
  const studentOf = (chargeId: string): string | null =>
    payer.rows.find((row) => row.charge.id === chargeId)?.studentName ?? null;
  const nextReached = creditShares(base, charge, { cents: reading.extra, on }).shares.length;
  return {
    resumed,
    changed,
    restart,
    forget,
    charge,
    enrollment,
    overdue: chargeStatus(accountOf(base, charge), today) === "late",
    expected,
    reading,
    names,
    follows,
    /** The amount says it all: nothing to ask. */
    matched,
    /** What the fees typed ask for, when it is more than what came in. */
    needs: over && split && answer === "fee" ? expected.base + split.cents : null,
    onlySplit,
    fees: {
      fee: over && split.of === "fee" ? split.cents : reading.lateFee,
      interest: over && split.of === "interest" ? split.cents : reading.interest,
    },
    answer,
    answers,
    targets,
    surplus,
    /** What stays in this charge by the answer chosen; the rest is the surplus. */
    ownCents: answer === "elsewhere" ? (cents ?? 0) - surplus : (cents ?? 0) - reading.extra,
    spread,
    elsewhere: taking.map(({ id }) => id),
    /** Said by the person, or just what is late: an unusual amount that is no slip. */
    explained: picked === "elsewhere" || value.elsewhere !== null || spread?.left === 0,
    setElsewhere: (ids: readonly string[]) => set({ elsewhere: ids }),
    cents,
    on,
    dayPending,
    setDayPending,
    method,
    agree,
    newTerms,
    monthly,
    withLate,
    canIncludeLate: agree && oldestLate !== undefined,
    weekend,
    onTime,
    next,
    refusal,
    card,
    noFee,
    factsOpen,
    editing,
    byPix: method === USUAL_METHOD,
    payerName: details.payer?.name ?? null,
    facts: {
      times: value.times,
      pct: value.pct,
      bearer: value.bearer,
      thirdParty: value.thirdParty,
      proof: value.proof,
    },
    setFacts: (patch: Partial<FactsTyped>) => set(patch),
    setProof: (file: File) => set({ proof: { file, error: null } }),
    /** Fills what nobody typed; the rest is only offered. */
    setRead: (file: File, read: ProofRead) =>
      set((now) => {
        if (now.proof?.file !== file) return {};
        const fill = !now.touched && !byCard && read.cents !== null;
        return {
          proof: { ...now.proof, read },
          ...(fill && { amount: read.cents, touched: true, split: null }),
          ...(read.on && now.on === first.on && { on: read.on }),
        };
      }),
    fillFrom: ({ cents: amount, on: day }: ProofRead) =>
      set({
        ...(amount !== null && { amount, touched: true, split: null }),
        ...(day && { on: day }),
      }),
    extras: onlyCredit
      ? undefined
      : extrasOf({
          spread,
          facts,
          proof: value.proof?.file ?? null,
          again: editing && factsOpen,
          id: money.id,
          parts,
          rows: payer.rows,
          newId,
        }),
    studentOf,
    destinations: next
      ? destinationWords({
          charge,
          before: base,
          after: next,
          spread,
          owedOf: (id) => targets.find((target) => target.charge.id === id)?.owed ?? 0,
          studentOf,
          today,
        })
      : null,
    nextTaking: (next?.charges ?? []).filter(({ credits }) =>
      credits.some(({ from }) => from === charge.id),
    ).length,
    nextReached,
    undecided,
    withoutFees,
    creditStays: answer === "next" && enrollment !== undefined && nextReached === 0,
    credit,
    usesCredit,
    onlyCredit,
    // What is left to pay changes with it, so the amount is suggested again.
    setWithCredit: (use: boolean) =>
      set({ withCredit: use, touched: false, split: null, picked: null, withoutFees: false }),
    setMethod: (code: string | null) => set({ method: code }),
    setPart: (of: Part, typed: number | null) =>
      set(follows ? { [of]: typed } : { split: typed === null ? null : { of, cents: typed } }),
    /** The amount becomes what the fees typed over it ask for. */
    receiveNeeded: () =>
      set({
        ...WITH_FEES,
        fee: split?.of === "fee" ? split.cents : 0,
        interest: split?.of === "interest" ? split.cents : 0,
      }),
    setPicked: (id: PanelAnswer | null) => set({ picked: id }),
    setAgree: (yes: boolean) => set({ agree: yes }),
    setWithLate: (yes: boolean) => set({ withLate: yes }),
    setOnTime: (yes: boolean) => set({ onTime: yes, split: null }),
    setAmount: (amount: number | null) => set({ touched: true, amount, split: null }),
    choose: ({ id, cents: amount }: Named) =>
      set(
        id === "fees"
          ? WITH_FEES
          : {
              touched: true,
              amount,
              split: null,
              picked: null,
              withoutFees: charged && id === "base",
            },
      ),
    setDay: (iso: string) => set({ on: iso }),
  };
}
