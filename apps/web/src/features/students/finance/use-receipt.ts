"use client";
import { useState } from "react";
import { formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  agreeableInterest,
  chargeStatus,
  enrollmentOf,
  isWeekendDelay,
  nextCharge,
  openTuition,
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
  type LedgerFacts,
  type Spread,
} from "@lazuli/domain/student-ledger";
import type { PayerOpenCharge } from "@lazuli/validators";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { usePayerCharges } from "./payer-charges";
import type { PanelAnswer } from "./reading";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import type { LedgerExtras } from "./use-ledger-saving";

const USUAL_METHOD = "PIX";
export type Named = { id: "fees" | "base" | "on-time"; label: string; cents: number };
export type ReceiptForm = ReturnType<typeof useReceipt>;
const FIRST_TARGET = 2;
/** The same money on several charges is one payment, whoever the students are. */
function paidTogether(
  { others, shares }: Spread<LedgerFacts>,
  input: {
    id: string;
    parts: readonly { chargeId: string; receiptId: string }[];
    rows: readonly PayerOpenCharge[];
    newId: (index: number) => string;
  },
): LedgerExtras {
  const { id, parts, rows, newId } = input;
  const used = parts.filter(({ chargeId }) => shares.some(({ charge }) => charge.id === chargeId));
  const receiptIds = [id, ...used.map(({ receiptId }) => receiptId)];
  return {
    payments: [{ id: newId(FIRST_TARGET + parts.length), receiptIds }],
    others: others.flatMap(({ id: chargeId, receipts, settled }) => {
      const version = rows.find(({ charge }) => charge.id === chargeId)?.version;
      const receipt = receipts.find((row) => receiptIds.includes(row.id));
      return version && receipt && settled ? [{ chargeId, version, receipt, settled }] : [];
    }),
  };
}
/** What came in, and what it means: the whole state of the panel. */
export function useReceipt(saved: Charge, editing: boolean) {
  const ledger = useLedger();
  const { today } = useStore();
  const newId = useNewIds();
  const payer = usePayerCharges();
  // Correcting a payment is registering it again, starting from what is written.
  const read = editing ? withoutLastReceipt(ledger, saved.id) : ledger;
  const [withCredit, setWithCredit] = useState(false);
  const credited = withAllFreeCredit(read, { to: saved.id, today });
  const credit = editing ? 0 : credited.used;
  const usesCredit = withCredit && credit > 0;
  const base = usesCredit ? credited.ledger : read;
  const charge: Charge = base.charges.find(({ id }) => id === saved.id) ?? saved;
  const enrollment = enrollmentOf(charge, base.enrollments);
  const last = editing ? saved.receipts.at(-1) : undefined;
  const usual = ledger.methods.some(({ code }) => code === USUAL_METHOD) ? USUAL_METHOD : null;
  const [on, setOn] = useState(last?.on ?? today);
  const [typed, setTyped] = useState<number | null>(last?.cents ?? null);
  const [touched, setTouched] = useState(editing);
  const [method, setMethod] = useState(last ? last.method : usual);
  const [fee, setFee] = useState<number | null>(null);
  const [picked, setPicked] = useState<PanelAnswer | null>(null);
  const [elsewhere, setElsewhere] = useState<readonly string[]>([]);
  const [withoutFees, setWithoutFees] = useState(false);
  const [agree, setAgree] = useState(false);
  const [withLate, setWithLate] = useState(false);
  const [onTime, setOnTime] = useState(true);

  const weekend = isWeekendDelay(charge.due, on);
  // The money keeps its real day; only the account is made as if it were the due date.
  const { expected, refusal: dayRefusal } = receivableOn(
    accountOf(base, charge),
    weekend && onTime ? charge.due : on,
  );
  const cents = touched ? typed : expected.total;
  const reading = readReceipt({ expected, received: cents ?? 0, typedFee: fee, withoutFees });
  const surplus = reading.extra > 0 ? surplusOf(expected, cents ?? 0, withoutFees) : 0;
  const targets =
    surplus > 0
      ? surplusTargets(base, { except: charge.id, on, surplus, outside: payer.books })
      : [];
  const answers: PanelAnswer[] =
    targets.length > 0 ? [...reading.answers, "elsewhere"] : reading.answers;
  const chosen = answers.find((id) => id === picked);
  const answer = chosen ?? (reading.ask ? null : (answers[0] ?? null));
  const taking = targets.filter((target) => elsewhere.includes(target.charge.id));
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
  // Money of a day that has not come yet is not accepted, so nothing is previewed for it.
  const filled = cents !== null && cents > 0 && on !== "" && on <= today;
  // The credit alone may be all there is to register.
  const onlyCredit = usesCredit && !cents;
  const undecided =
    (reading.ask && answer === null) || (answer === "elsewhere" && taking.length === 0);
  const money = {
    // A corrected receipt is still the same one, with its proofs and its history.
    id: last?.id ?? newId(0),
    on,
    cents: cents ?? 0,
    method,
    expected,
    apart: { id: newId(1), description: formatMessage(copyPt.ledgerFeesOf, date(charge.due)) },
  };
  const parts = taking.map((target, index) => ({
    chargeId: target.charge.id,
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
    on === today &&
    method === usual &&
    fee === null &&
    picked === null &&
    !agree &&
    !usesCredit;
  useProposal(looking || undecided ? null : next);
  return {
    charge,
    enrollment,
    overdue: chargeStatus(accountOf(base, charge), today) === "late",
    expected,
    reading,
    answer,
    answers,
    targets,
    surplus,
    spread,
    elsewhere: taking.map((target) => target.charge.id),
    setElsewhere,
    cents,
    on,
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
    extras: spread ? paidTogether(spread, { ...money, parts, rows: payer.rows, newId }) : undefined,
    studentOf: (chargeId: string) =>
      payer.rows.find((row) => row.charge.id === chargeId)?.studentName ?? null,
    undecided,
    withoutFees,
    creditStays:
      answer === "next" && enrollment !== undefined && nextCharge(base, charge) === undefined,
    credit,
    usesCredit,
    onlyCredit,
    setWithCredit: (use: boolean) => {
      setWithCredit(use);
      // What is left to pay changed, so the amount is suggested again.
      setTouched(false);
      setFee(null);
      setPicked(null);
      setWithoutFees(false);
    },
    setMethod,
    setFee,
    setPicked,
    setAgree,
    setWithLate,
    setOnTime: (next: boolean) => {
      setOnTime(next);
      setFee(null);
    },
    setAmount: (value: number | null) => {
      setTouched(true);
      setTyped(value);
      setFee(null);
    },
    choose: ({ id, cents: value }: Named) => {
      setTouched(true);
      setTyped(value);
      setFee(null);
      setPicked(null);
      setWithoutFees(expected.total > expected.base && id === "base");
    },
    setDay: (iso: string) => {
      setOn(iso);
      setFee(null);
    },
  };
}
