"use client";
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import {
  accountOf,
  addMonths,
  balanceOf,
  dayOf,
  givenBack,
  hasLaterFacts,
  lastHeld,
  isPaid,
  monthsBetween,
  receivedOf,
  withFate,
  type Charge,
  type Fate,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, MonthStep } from "./inputs";
import { refundKey, useKept } from "./kept";
import { Notice } from "./panel";
import { useHeldPreview, type HeldPreview } from "./panel-held";
import { ReasonField, withReason } from "./reason";
import { fateWords, owedAfter, owedOn, owedOnWords, refundOf, reopenedWords } from "./refund";
import type { LedgerExtras } from "./use-ledger-saving";
import { useLedger, useStore } from "./store";
import { chargeLabel, feesWords } from "./texts";
import styles from "./panel.module.css";

/** One way the money goes back, in the box under its button; the panel around it saves it. */
export type ReturnBox = {
  /** What is saved; null while something is missing. */
  next: LedgerFacts | null;
  text: string;
  extras: LedgerExtras;
  /** What it does, told before anybody confirms. */
  sentence: ReactElement;
  fields: ReactElement;
};
/** The two ways that ask why. */
export type Returning = "refund" | "part";
/** Which box is open; the last one only shows what taking a mistake back does. */
export type OpenBox = Returning | "mistake";

const FATES: readonly { id: Fate["do"]; label: string }[] = [
  { id: "open", label: copyPt.ledgerStillOpen },
  { id: "cancel", label: copyPt.cancel },
  { id: "due", label: copyPt.ledgerFateDue },
];

type Typed = {
  /** Shared by the two ways, so changing between them keeps it. */
  reason: string;
  /** The box it was typed in, open again when the person comes back. */
  box: Returning;
  chosen: Fate["do"];
  bookKept: boolean;
  due: string;
  /** The day somebody wrote stays the day of every month the steps go through. */
  day: number;
  forgives: boolean;
};
export type RefundKept = ReturnType<typeof useKept<Typed>>;
/** Kept by charge while the page is open, from the reason typed beside the button on. */
export function useRefundKept(charge: Charge, isOpen: boolean): RefundKept {
  return useKept<Typed>(
    {
      owner: useLedger().studentId,
      key: refundKey(charge.id),
      seen: [charge.receipts, charge.due, charge.cents],
      inMemory: true,
      isOpen,
    },
    {
      reason: "",
      box: "refund",
      chosen: "open",
      bookKept: false,
      due: charge.due,
      day: dayOf(charge.due),
      forgives: false,
    },
  );
}

/** The ledger with the money given back; the server works it out when something came later. */
function useReturned(
  charge: Charge,
  { today, active }: { today: string; active: boolean },
): Omit<HeldPreview, "after"> & { after: LedgerFacts | null } {
  const ledger = useLedger();
  const held = active && hasLaterFacts(accountOf(ledger, charge));
  const last = lastHeld(charge);
  const preview = useHeldPreview({
    charge,
    receipts: held
      ? charge.receipts.map((row) => (row === last ? { ...row, cents: 0 } : row))
      : charge.receipts,
    text: copyPt.reversal,
    refunds: held ? refundOf(charge, { today }) : null,
  });
  if (!active) return { after: null, refused: null, waiting: false };
  if (held) return preview;
  const after: LedgerFacts = givenBack<LedgerFacts>(ledger, { chargeId: charge.id, on: today });
  return { after, refused: null, waiting: false };
}

type FateForm = {
  fate: Fate;
  setChosen: (chosen: Fate["do"]) => void;
  bookKept: boolean;
  setBookKept: (kept: boolean) => void;
  setDue: (iso: string) => void;
  months: number;
  step: (months: number) => void;
  forgives: boolean;
  setForgives: (forgives: boolean) => void;
  ready: boolean;
};
function useFate(charge: Charge, { value, set }: RefundKept): FateForm {
  const { today } = useStore();
  const { chosen, bookKept, due, day, forgives } = value;
  let fate: Fate = { do: "open" };
  if (chosen === "cancel") fate = { do: "cancel", bookKept };
  // Interest can only start again from a day ahead.
  if (chosen === "due") fate = { do: "due", due, forgives: forgives && due > today };
  return {
    fate,
    setChosen: (next: Fate["do"]): void => set({ chosen: next }),
    bookKept,
    setBookKept: (next: boolean): void => set({ bookKept: next }),
    setDue: (iso: string): void => set({ due: iso, ...(iso && { day: dayOf(iso) }) }),
    months: due ? monthsBetween(charge.due, due) : 0,
    step: (months: number): void => set({ due: addMonths(charge.due, { months, day }) }),
    forgives,
    setForgives: (next: boolean): void => set({ forgives: next }),
    ready: fate.do !== "due" || (due !== "" && due !== charge.due),
  };
}

/** What a choice asks next shows up under the footer on a short screen. */
function AskedNext({ children }: { children: ReactNode }): ReactElement {
  const asked = useRef<HTMLDivElement>(null);
  useEffect(() => {
    asked.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div className={styles.enter} ref={asked}>
      {children}
    </div>
  );
}

/** Why the money went back and what becomes of the charge, saved as one change. */
export function useRefundBox(
  charge: Charge,
  { kept, active }: { kept: RefundKept; active: boolean },
): ReturnBox {
  const { today } = useStore();
  const ledger = useLedger();
  const form = useFate(charge, kept);
  const { fate, ready } = form;
  const said = kept.value.reason.trim() || copyPt.exitReasonsNotGiven;
  // The preview does not depend on the reason, so typing never asks for it again.
  const { after, refused, waiting } = useReturned(charge, { today, active });
  const next = after && ready ? withFate<LedgerFacts>(after, { id: charge.id, fate, today }) : null;
  const stands = Boolean(after?.charges.some((row) => row.id === charge.id && isPaid(row)));
  const { action, did } = fateWords(charge, { fate, stands, told: ledger });
  return {
    next,
    text: withReason(did, said),
    extras: { refunds: refundOf(charge, { today, reason: said }) },
    sentence: refused ? (
      <span className={styles.failed}>{refused}</span>
    ) : (
      <>
        {next ? <strong className="block">{action}</strong> : null}
        <Result
          after={after}
          before={charge}
          fate={ready ? fate : null}
          next={next}
          waiting={waiting}
        />
        <Reopened after={next} charge={charge} />
      </>
    ),
    fields: <Questions after={after} charge={charge} form={form} kept={kept} stands={stands} />,
  };
}

function Reopened({
  charge,
  after,
}: {
  charge: Charge;
  after: LedgerFacts | null;
}): ReactElement | null {
  const { today } = useStore();
  const before = useLedger();
  const others = after && reopenedWords(charge, { before, after, today });
  return others ? <span className="block">{others}</span> : null;
}

/** The reason, the same one whatever box is open. */
export function ReturnReason({ box, kept }: { box: Returning; kept: RefundKept }): ReactElement {
  const { reason } = kept.value;
  return (
    <ReasonField
      hint={box === "refund" ? copyPt.ledgerNoReasonHint : undefined}
      label={copyPt.undoTerminationReason}
      onChange={(next) => kept.set({ reason: next, box: next ? box : "refund" })}
      optional
      value={reason}
    />
  );
}

type Asking = { charge: Charge; after: LedgerFacts | null; form: FateForm; stands: boolean };
function Questions({ kept, ...asking }: Asking & { kept: RefundKept }): ReactElement {
  const { charge, form } = asking;
  return (
    <>
      <Shared charge={charge} />
      <ReturnReason box="refund" kept={kept} />
      <Choice
        label={charge.kind === "TUITION" ? copyPt.ledgerAskFate : copyPt.ledgerAskFateCharge}
        onChange={form.setChosen}
        options={FATES}
        value={form.fate.do}
      />
      <Asked {...asking} />
    </>
  );
}

/** What each choice asks next. */
function Asked({
  charge,
  after,
  form,
  stands,
}: {
  charge: Charge;
  after: LedgerFacts | null;
  form: FateForm;
  stands: boolean;
}): ReactElement | null {
  const { fate, bookKept, setBookKept } = form;
  if (fate.do === "due") return <NewDue after={after} due={fate.due} form={form} id={charge.id} />;
  if (fate.do !== "cancel" || charge.kind !== "MATERIAL" || stands) return null;
  return (
    <AskedNext>
      <Choice
        label={copyPt.ledgerAskBookKept}
        onChange={(answer) => setBookKept(answer === "yes")}
        options={[
          { id: "no", label: copyPt.no },
          { id: "yes", label: copyPt.yes },
        ]}
        value={bookKept ? "yes" : "no"}
      />
    </AskedNext>
  );
}

/** One payment of several charges, or of siblings: only the part of this one goes back. */
function Shared({ charge }: { charge: Charge }): ReactElement | null {
  const ledger = useLedger();
  const { details } = ledger;
  const last = lastHeld(charge);
  if (!last || !details.payments[last.id]?.shared) return null;
  return (
    <Notice>
      {formatMessage(copyPt.ledgerSharedRefund, chargeLabel(charge, ledger), money(last.cents))}
    </Notice>
  );
}

function NewDue({
  id: chargeId,
  after,
  due,
  form,
}: {
  id: string;
  after: LedgerFacts | null;
  due: string;
  form: FateForm;
}): ReactElement {
  const { today } = useStore();
  const owed = after && owedOn(after, { id: chargeId, on: today });
  const fees = owed ? owed.lateFee + owed.interest : 0;
  return (
    <AskedNext>
      <div className={styles.grid}>
        <Field label={copyPt.newDueDate}>
          {(id) => <DateBox id={id} onCommit={form.setDue} value={due} />}
        </Field>
        <div className={styles.whole}>
          <MonthStep
            idle={copyPt.ledgerShiftIdle}
            label={copyPt.ledgerShiftDue}
            onChange={form.step}
            value={form.months}
          />
        </div>
      </div>
      {owed && fees > 0 && due > today ? (
        <label className={styles.check}>
          <Checkbox checked={form.forgives} onCheckedChange={form.setForgives} />
          <span>{formatMessage(copyPt.ledgerZeroFees, feesWords(owed), money(fees))}</span>
        </label>
      ) : null}
    </AskedNext>
  );
}

/** What the charge owes with the choice made, read from the facts that the button saves. */
function Result({
  before,
  after,
  next,
  fate,
  waiting,
}: {
  before: Charge;
  after: LedgerFacts | null;
  next: LedgerFacts | null;
  /** Null while the new date is missing. */
  fate: Fate | null;
  waiting: boolean;
}): ReactElement | null {
  const { today } = useStore();
  const ledger = useLedger();
  const { id } = before;
  if (waiting) return <>{copyPt.checking}</>;
  if (!fate) return <>{copyPt.ledgerNewDueMissing}</>;
  if (!after || !next) return null;
  if (fate.do === "open")
    return <>{owedAfter(before, { before: ledger, after, deed: "refund", today })}</>;
  if (fate.do === "due") {
    const owed = owedOn(next, { id, on: fate.due });
    return owed ? <>{owedOnWords(owed, fate.due)}</> : null;
  }
  return <>{canceledWords(after, { id, today })}</>;
}
function canceledWords(after: LedgerFacts, { id, today }: { id: string; today: string }): string {
  const back = after.charges.find((row) => row.id === id);
  if (!back || !isPaid(back)) return copyPt.ledgerFateNothingOwed;
  const rest = Math.max(
    owedOn(after, { id, on: today })?.total ?? 0,
    balanceOf(accountOf(after, back)),
  );
  return formatMessage(copyPt.ledgerFateRest, money(receivedOf(back)), money(rest));
}
