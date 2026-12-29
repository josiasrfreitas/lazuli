"use client";
import { useState } from "react";
import {
  accountOf,
  chargeStatus,
  receivableOn,
  withoutLastReceipt,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { destinationWords } from "./destinations";
import { lastOfVisit, receiptKey, useKept } from "./kept";
import { NO_FACTS, type FactsTyped, type ProofRead } from "./payment-facts";
import { titleGiven, type Titled } from "./discount-title";
import { usePayerCharges } from "./payer-charges";
import type { PanelAnswer } from "./reading";
import {
  USUAL_METHOD,
  isLooking,
  isOneOff,
  nextReachedBy,
  workOf,
  type Named,
  type Part,
  type Start,
  type Typed,
  type Work,
} from "./receipt-work";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import type { Ledger } from "./use-ledger-saving";

const WITH_FEES = {
  touched: false,
  amount: null,
  split: null,
  picked: null,
  withoutFees: false,
  fees: true,
  agree: false,
} satisfies Partial<Typed>;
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

type Opening = Pick<Start, "ledger" | "saved" | "editing" | "today">;
/** The day suggested: of the receipt corrected, of the other charges paid now, or today. */
function dayFirst({ ledger, saved, today }: Opening, last: Start["last"]): string {
  if (last) return last.on;
  // What was given back is received again now; the day of the money that went back is over.
  const returned = accountOf(ledger, saved).history.refunds.length > 0;
  return (returned ? null : lastOfVisit(ledger.studentId)?.on) ?? today;
}
/** Corrected, it keeps the discount it gave, and its name, unless the person says otherwise. */
const discountFirst = ({
  last,
  gave,
}: Pick<Start, "last" | "gave">): Pick<Typed, "picked" | "title"> => ({
  picked: gave > 0 ? "forgive" : null,
  title: last?.forgivenTitle ?? "",
});
const forgivenOf = (charge: Charge | undefined): number => charge?.settled?.forgiven ?? 0;
function firstOf(
  opening: Opening,
  { last, had, gave, usual }: Pick<Start, "last" | "had" | "gave" | "usual">,
): Typed {
  const { editing, ledger } = opening;
  return {
    on: dayFirst(opening, last),
    amount: last?.cents ?? null,
    touched: editing && !had,
    method: last ? last.method : usual,
    ...(had ?? { fee: null, interest: null }),
    split: null,
    fees: had !== null,
    ...discountFirst({ last, gave }),
    reason: "",
    elsewhere: null,
    withoutFees: false,
    onTime: !had,
    withCredit: false,
    agree: false,
    ...NO_FACTS,
    thirdParty: ledger.details.payments[last?.id ?? ""]?.thirdPartyName ?? null,
  };
}
function startOf(opening: Opening): Start {
  const { ledger, saved, editing } = opening;
  // Correcting a payment is registering it again, starting from what is written.
  const read = editing ? withoutLastReceipt(ledger, saved.id) : ledger;
  const last = editing ? saved.receipts.at(-1) : undefined;
  const planned = ledger.details.planned[saved.id];
  const usual =
    [planned?.method, lastOfVisit(ledger.studentId)?.method, USUAL_METHOD].find((code) =>
      ledger.methods.some((row) => row.code === code),
    ) ?? null;
  const had = editing ? feesOf(read, saved) : null;
  // Nothing when it is a new one: what is read is what is saved.
  const gave = forgivenOf(saved) - forgivenOf(read.charges.find(({ id }) => id === saved.id));
  const known = { last, had, gave, usual };
  return { ...opening, read, ...known, first: firstOf(opening, known) };
}

type Shown = {
  /** Its date is over, whatever came in. */
  overdue: boolean;
  /** What the fees typed ask for, when it is more than what came in. */
  needs: number | null;
  fees: Record<Part, number>;
  /** What stays in this charge by the answer chosen; the rest is the surplus. */
  ownCents: number;
  /** A discount given now, only on this charge; nothing when it is another answer. */
  oneOff: number;
  /** It still has to be told what that discount is called. */
  lacksTitle: boolean;
  /** The other charges that the surplus pays. */
  elsewhere: string[];
  /** Said by the person, or just what is late: an unusual amount that is no slip. */
  explained: boolean;
  nextTaking: number;
  nextReached: number;
  creditStays: boolean;
};
/** What leaves this charge by the answer chosen. */
function beyondOf({ answer, surplus, reading }: Work): number {
  if (answer === "lower") return 0;
  return answer === "elsewhere" ? surplus : reading.extra;
}
function shownOf(work: Work): Shown {
  const { base, charge, today, expected, reading, over, answer } = work;
  const nextReached = nextReachedBy(work);
  const beyond = beyondOf(work);
  const oneOff = oneOffOf(work);
  return {
    overdue: chargeStatus(accountOf(base, charge), today) === "late",
    needs: over && answer === "fee" ? expected.base + over.cents : null,
    fees: {
      fee: reading.lateFee,
      interest: reading.interest,
      ...(over && { [over.of]: over.cents }),
    },
    ownCents: (work.cents ?? 0) - beyond,
    oneOff,
    lacksTitle: oneOff > 0 && !titleGiven(work.value.title, needsTitle(work, oneOff)),
    elsewhere: work.taking.map(({ id }) => id),
    explained: isExplained(work),
    nextTaking: takingFrom(charge.id, work.next),
    nextReached,
    creditStays: answer === "next" && work.enrollment !== undefined && nextReached === 0,
  };
}
const oneOffOf = (work: Work): number =>
  isOneOff(work)
    ? (work.next?.charges.find(({ id }) => id === work.charge.id)?.settled?.forgiven ?? 0) -
      (work.charge.settled?.forgiven ?? 0)
    : 0;
/** Correcting a receipt from before titles does not ask for one, unless it lets go of more. */
const needsTitle = ({ last, gave }: Work, oneOff: number): boolean =>
  last?.forgivenTitle !== undefined || oneOff > gave;
const isExplained = ({ value, spread }: Work): boolean =>
  value.picked === "elsewhere" || value.elsewhere !== null || spread?.left === 0;
const takingFrom = (chargeId: string, next: LedgerFacts | null): number =>
  (next?.charges ?? []).filter(({ credits }) => credits.some(({ from }) => from === chargeId))
    .length;

type StudentOf = (chargeId: string) => string | null;
function destinationsOf(work: Work, studentOf: StudentOf): string | null {
  const { charge, base, next, spread, targets, today } = work;
  if (!next) return null;
  return destinationWords({
    charge,
    before: base,
    after: next,
    spread,
    owedOf: (id) => targets.find((target) => target.charge.id === id)?.owed ?? 0,
    studentOf,
    today,
  });
}

type Kept = ReturnType<typeof useKept<Typed>>;
type Setters = {
  setElsewhere: (ids: readonly string[]) => void;
  setFacts: (patch: Partial<FactsTyped>) => void;
  setProof: (file: File) => void;
  /** Fills what nobody typed; the rest is only offered. */
  setRead: (file: File, read: ProofRead) => void;
  fillFrom: (read: ProofRead) => void;
  setWithCredit: (use: boolean) => void;
  setMethod: (code: string | null) => void;
  setPart: (of: Part, typed: number | null) => void;
  /** The amount becomes what the fees typed over it ask for. */
  receiveNeeded: () => void;
  setPicked: (id: PanelAnswer | null) => void;
  setWhy: (patch: Partial<Titled>) => void;
  setAgree: (yes: boolean) => void;
  setOnTime: (yes: boolean) => void;
  setAmount: (amount: number | null) => void;
  choose: (name: Named) => void;
  setDay: (iso: string) => void;
};
function settersOf(set: Kept["set"], { value, first, byCard, follows, charged }: Work): Setters {
  const { split } = value;
  return {
    setElsewhere: (ids) => set({ elsewhere: ids }),
    setFacts: (patch) => set(patch),
    setProof: (file) => set({ proof: { file, error: null } }),
    setRead: (file, read) =>
      set((now) => {
        if (now.proof?.file !== file) return {};
        const fill = !now.touched && !byCard && read.cents !== null;
        return {
          proof: { ...now.proof, read },
          ...(fill && { amount: read.cents, touched: true, split: null }),
          ...(read.on && now.on === first.on && { on: read.on }),
        };
      }),
    fillFrom: ({ cents: amount, on: day }) =>
      set({
        ...(amount !== null && { amount, touched: true, split: null }),
        ...(day && { on: day }),
      }),
    // What is left to pay changes with it, so the amount is suggested again.
    setWithCredit: (use) =>
      set({
        withCredit: use,
        touched: false,
        split: null,
        picked: null,
        withoutFees: false,
        agree: false,
      }),
    setMethod: (code) => set({ method: code }),
    setPart: (of, typed) =>
      set({
        ...(follows ? { [of]: typed } : { split: typed === null ? null : { of, cents: typed } }),
        // Back to what is agreed there is nothing else to agree.
        ...(typed === null && { agree: false }),
      }),
    receiveNeeded: () =>
      set({
        ...WITH_FEES,
        fee: split?.of === "fee" ? split.cents : 0,
        interest: split?.of === "interest" ? split.cents : 0,
      }),
    setPicked: (id) => set({ picked: id }),
    setWhy: (patch) => set(patch),
    setAgree: (yes) => set({ agree: yes }),
    setOnTime: (yes) => set({ onTime: yes, split: null }),
    setAmount: (amount) => set({ touched: true, amount, split: null, agree: false }),
    choose: ({ id, cents: amount }) =>
      set(
        id === "fees"
          ? WITH_FEES
          : {
              touched: true,
              amount,
              split: null,
              picked: null,
              agree: false,
              withoutFees: charged && id === "base",
            },
      ),
    // Over other days the same interest is another by the month.
    setDay: (iso) => set({ on: iso, agree: false }),
  };
}

/** A file does not survive the page: after a reload only the rest of what was typed is back. */
const withFile = (stored: Typed): Typed => ({
  ...stored,
  // Kept by the page from before there were titles.
  title: stored.title ?? "",
  proof: stored.proof?.file instanceof File || stored.proof?.error ? stored.proof : null,
});

export type ReceiptForm = Work &
  Shown &
  Setters &
  Pick<Typed, "on" | "method" | "onTime" | "title" | "reason" | "agree"> &
  Pick<Kept, "resumed" | "changed" | "restart" | "forget"> & {
    dayPending: boolean;
    setDayPending: (pending: boolean) => void;
    byPix: boolean;
    payerName: string | null;
    facts: FactsTyped;
    studentOf: StudentOf;
    destinations: string | null;
  };
/** What came in, and what it means: the whole state of the panel. */
export function useReceipt(saved: Charge, editing: boolean): ReceiptForm {
  const ledger: Ledger = useLedger();
  const { today } = useStore();
  const newId = useNewIds();
  const payer = usePayerCharges();
  const start = startOf({ ledger, saved, editing, today });
  const [dayPending, setDayPending] = useState(false);
  const {
    value: stored,
    set,
    ...kept
  } = useKept<Typed>(
    {
      owner: ledger.studentId,
      key: editing ? `fix:${saved.id}` : receiptKey(saved.id),
      seen: [saved.receipts, saved.credits, saved.cents, saved.due, saved.own],
    },
    start.first,
  );
  const value = withFile(stored);
  const work = workOf(start, { value, payer, newId });
  useProposal(isLooking(work) || work.undecided ? null : work.next);
  const studentOf: StudentOf = (chargeId) =>
    payer.rows.find((row) => row.charge.id === chargeId)?.studentName ?? null;
  const { on, method, onTime, title, reason, agree, times, pct, bearer, thirdParty, proof } = value;
  return {
    ...work,
    ...shownOf(work),
    ...settersOf(set, work),
    ...kept,
    on,
    method,
    onTime,
    title,
    reason,
    agree,
    dayPending,
    setDayPending,
    byPix: method === USUAL_METHOD,
    payerName: ledger.details.payer?.name ?? null,
    facts: { times, pct, bearer, thirdParty, proof },
    studentOf,
    destinations: destinationsOf(work, studentOf),
  };
}
