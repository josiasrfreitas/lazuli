"use client";
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { hasReceipt, type LedgerEnrollment, type LedgerFacts } from "@lazuli/domain/student-ledger";
import { useRouter } from "next/navigation";
import { Button, DialogTitle } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import { SessionExpired } from "../../shared/session-expired";
import copyPt from "../../../i18n/pt";
import { dateWaits } from "./inputs";
import { Conditions, Continuity } from "./sheet-parts";
import { ExtraRows, focusLine } from "./sheet-extras";
import { SheetRows } from "./sheet-rows";
import { PeriodNote, crossingWords } from "./sheet-period";
import { StartFrom } from "./sheet-start";
import { Total } from "./sheet-total";
import {
  discountOver,
  enrollmentFrom,
  firstDayIn,
  outsideRoom,
  unfinished,
  withAgreement,
  withOffer,
  type Missing,
  type SheetDraft,
  type SheetState,
} from "./sheet-state";
import { sheetTotals } from "./sheet-totals";
import { initialSheet } from "./sheet-initial";
import { payerLacks } from "./payer";
import { forgetSheet, keepSheet, openedSheet, sheetDraft } from "./sheet-draft";
import { useSchoolTerms } from "./school-terms";
import { resaleLacks } from "./sheet-resale";
import { blockedBy, chargesSomeone, savingOf, type Blocked } from "./sheet-save";
import { useLedger, useStore, type SheetMode, type SheetTarget } from "./store";
import { enrollmentName, tooMuchWords, type Naming } from "./texts";
import styles from "./sheet.module.css";

const ACTION: Record<SheetMode, string> = {
  new: copyPt.ledgerCreateEnrollment,
  fix: copyPt.scheduleSave,
  renew: copyPt.ledgerCreateEnrollment,
};

export type Change = (change: (now: SheetState) => SheetState) => void;
type Opened = { initial: SheetState; state: SheetState; setState: Change };
/** The sheet as it opened, and as it is now: from the draft of the last time, if there is one. */
function useSheet(target: SheetTarget): Opened {
  const { today } = useStore();
  const ledger = useLedger();
  const [initial] = useState(() => initialSheet(ledger, { target, today }));
  const [state, write] = useState<SheetState>(
    () => sheetDraft(ledger.studentId, target)?.state ?? initial,
  );
  const setState = useCallback<Change>(
    (change) => write((now) => withFirstDay(now, change(now))),
    [],
  );
  return { initial, state, setState };
}

/** What was refused is no longer what is written here. */
function useRefusal(state: SheetState): void {
  const { failure, dismiss } = useStore();
  const refused = useRef<SheetState | null>(null);
  useEffect(() => {
    if (!failure) refused.current = null;
    else if (!refused.current) refused.current = state;
    else if (refused.current !== state) dismiss();
  }, [failure, state, dismiss]);
}

/**
 * With no contract to go on from, a new one starts from the terms of the school, as soon as they
 * arrive. A full scholarship has no amount written anywhere either, so it starts there too.
 */
function useOffer({ initial, state, setState }: Opened): ReturnType<typeof useSchoolTerms> {
  const offer = useSchoolTerms(initial.monthly === null);
  const fresh = state.agreed && state.offer === null;
  useEffect(() => {
    if (fresh && offer.terms) setState((now) => withOffer(now, offer.terms));
  }, [fresh, offer.terms, setState]);
  return offer;
}

/** Kept as it is typed: coming back finds it here, and while it is open the browser asks first. */
export function useKept({ target, state, from }: SheetDraft, dirty: boolean): () => void {
  const { studentId } = useLedger();
  const recorded = useRef(false);
  useEffect(() => openedSheet(studentId, target), [studentId, target]);
  useEffect(() => {
    if (recorded.current) return;
    if (dirty) keepSheet(studentId, { target, state, ...(from && { from }) });
    else forgetSheet(studentId, target);
  }, [dirty, from, state, studentId, target]);
  return () => {
    recorded.current = true;
    forgetSheet(studentId, target);
  };
}

/** The first time, this arrives after the frame, which then had no field to begin at. */
export function useFirstField(): RefObject<HTMLFormElement | null> {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!form.current?.contains(document.activeElement))
      form.current?.querySelector<HTMLInputElement>("#mensalidade")?.focus();
  }, []);
  return form;
}

/** Saves what is written; `recorded` says that there is no draft to keep any more. */
function useSubmit(target: SheetTarget, recorded: () => void): (sent: SheetState) => void {
  const { openSheet, save, saving, readDraft, open } = useStore();
  const ledger = useLedger();
  return (sent) => {
    if (saving || target.mode === "fix") return;
    const { total } = sheetTotals(sent);
    const renewed = target.mode === "renew" ? sourceOf(ledger, target) : undefined;
    const did = didWords(ledger, { sent, renewed });
    const { next, extras } = savingOf(ledger, { state: sent, target });
    save(next, {
      text: total > 0 ? `${did}, ${money(total)}` : did,
      after: () => {
        openSheet(null);
        open({ kind: "enrollment", id: sent.id });
      },
      extras: {
        ...extras,
        // Also when the person left before the answer, or it would be offered to be saved again.
        saved: () => {
          recorded();
          readDraft();
        },
      },
    });
  };
}
const sourceOf = (
  { enrollments }: LedgerFacts,
  { enrollmentId }: SheetTarget,
): LedgerEnrollment | undefined => enrollments.find(({ id }) => id === enrollmentId);
function didWords(
  ledger: Naming,
  { sent, renewed }: { sent: SheetState; renewed: LedgerEnrollment | undefined },
): string {
  const name = enrollmentName(enrollmentFrom(sent), ledger);
  if (sent.known) return formatMessage(copyPt.ledgerDidAgree, name);
  if (renewed) return formatMessage(copyPt.ledgerDidRenew, enrollmentName(renewed, ledger), name);
  return formatMessage(copyPt.ledgerDidCreate, name);
}

/**
 * The whole enrollment on one sheet: its parts and what they add up to on the left, every
 * installment on the right. New, past, corrected and renewed enrollments are the same sheet.
 */
export default function EnrollmentSheet({
  target,
  closer,
}: {
  target: SheetTarget;
  /** How the frame around it closes: what was typed is kept as a draft. */
  closer: RefObject<() => void>;
}): ReactElement {
  const { openSheet, readDraft } = useStore();
  const ledger = useLedger();
  const { mode } = target;
  const router = useRouter();
  const opened = useSheet(target);
  const { initial, state, setState } = opened;
  const [known] = useState(() => new Set(initial.rows.map(({ id }) => id)));
  useRefusal(state);
  const dirty =
    JSON.stringify(typed(state)) !== JSON.stringify(typed(withOffer(initial, state.offer)));
  const offer = useOffer(opened);
  const source = sourceOf(ledger, target);
  const contractId = source?.contractId ?? null;
  const close = (): void => {
    readDraft();
    if (target.back) router.push(target.back);
    openSheet(null);
  };
  useEffect(() => {
    closer.current = close;
  });
  const submit = useSubmit(target, useKept({ target, state }, dirty));
  const form = useFirstField();
  const lacks = lacksOf(state, {
    initial,
    crossing: crossingWords(ledger, { state, target }),
    sold: ledger.details.soldBooks,
    paid: Boolean(ledger.details.payer ?? contractId),
  });
  const blocked = lacks.missing !== null || outsideRoom(state) !== null;
  return (
    <form
      className={styles.sheet}
      data-paid={state.rows.some((row) => hasReceipt(row)) || undefined}
      noValidate
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked && !dateWaits(event.currentTarget)) submit(state);
      }}
    >
      <Rail {...opened} offer={offer} source={source} target={target} />
      <div className={styles.stage}>
        <SheetRows setState={setState} state={state}>
          <ExtraRows
            contractId={contractId}
            known={known}
            renewing={mode === "renew"}
            setState={setState}
            state={state}
          />
        </SheetRows>
        <Foot {...{ blocked, close, dirty, lacks, mode, state, submit }} />
      </div>
    </form>
  );
}

function titleWords(
  state: SheetState,
  { mode, ledger }: { mode: SheetMode; ledger: Naming },
): string {
  if (mode === "fix") return copyPt.editContract;
  if (!state.known) return copyPt.ledgerNewEnrollment;
  return formatMessage(copyPt.ledgerAgreeTitle, enrollmentName(enrollmentFrom(state), ledger));
}
/** Whose it is, its parts, and what they add up to. */
function Rail({
  state,
  setState,
  target,
  source,
  offer,
}: Omit<Opened, "initial"> & {
  target: SheetTarget;
  source: LedgerEnrollment | undefined;
  offer: ReturnType<typeof useSchoolTerms>;
}): ReactElement {
  const { studentName } = useStore();
  const ledger = useLedger();
  const { mode } = target;
  return (
    <div className={styles.rail}>
      <header>
        <DialogTitle>{titleWords(state, { mode, ledger })}</DialogTitle>
        <p>{studentName}</p>
        <StartFrom target={target} />
      </header>
      <div className={styles.conditions}>
        <Conditions
          awaitingTerms={offer.loading}
          contractId={source?.contractId ?? null}
          mode={mode}
          period={<PeriodNote state={state} target={target} />}
          setState={setState}
          state={state}
          unset={offer.unset}
        />
        {mode === "renew" ? <Continuity setState={setState} state={state} target={target} /> : null}
      </div>
      <Total before={null} totals={sheetTotals(state)} />
    </div>
  );
}

function Foot({
  state,
  mode,
  lacks: { missing, line, uncontracted },
  dirty,
  blocked,
  close,
  submit,
}: {
  state: SheetState;
  mode: SheetMode;
  lacks: Lacks;
  dirty: boolean;
  /** There is something missing, or nothing to save. */
  blocked: boolean;
  close: () => void;
  submit: (sent: SheetState) => void;
}): ReactElement {
  const { saving } = useStore();
  const without = (): void => submit(withAgreement(state, false));
  return (
    <footer>
      <FootNote line={line} missing={missing} onWithout={uncontracted ? without : null} />
      <small className={styles.kept} data-on={dirty || undefined}>
        {copyPt.ledgerDraftLasts}
      </small>
      <Button disabled={saving} onClick={close} size="sm" type="button" variant="ghost">
        {dirty ? copyPt.ledgerKeepDraft : copyPt.close}
      </Button>
      <Button disabled={blocked} loading={saving} size="sm" type="submit">
        {state.known ? copyPt.ledgerAgreeAction : ACTION[mode]}
      </Button>
    </footer>
  );
}

type SoldBooks = Parameters<typeof resaleLacks>[1];
type Lacks = {
  /** Why it cannot be saved yet. */
  missing: string | null;
  /** The line it is missing from. */
  line: string | null;
  /** The contract is all that is missing, so the rest can be saved without it. */
  uncontracted: boolean;
};
const UNCONTRACTED = new Set<Blocked | null>([
  "monthly",
  "total",
  "free-monthly",
  "no-installments",
]);
function lacksOf(
  state: SheetState,
  {
    initial,
    crossing,
    sold,
    paid,
  }: { initial: SheetState; crossing: string | null; sold: SoldBooks; paid: boolean },
): Lacks {
  if (crossing) return { missing: crossing, line: null, uncontracted: false };
  const half = unfinished(state, initial);
  if (half) return { missing: missingWords(half), line: half.id, uncontracted: false };
  const resale = resaleLacks(state, sold);
  if (resale) return { ...resale, uncontracted: false };
  const problem = blockedBy(state);
  const uncontracted = !state.known && UNCONTRACTED.has(problem);
  if (problem) return { missing: problemWords(state, problem), line: null, uncontracted };
  const payer = chargesSomeone(state) && !paid ? payerLacks(state.payer) : null;
  return { missing: payer, line: null, uncontracted };
}
function problemWords(state: SheetState, problem: Blocked): string | null {
  if (problem !== "discount") return PROBLEM[problem];
  const tooMuch = discountOver(state);
  return tooMuch && tooMuchWords(tooMuch);
}

const PROBLEM: Record<Exclude<Blocked, "discount">, string> = {
  monthly: copyPt.ledgerMissingMonthly,
  total: copyPt.sheetMissingTotal,
  amounts: copyPt.sheetMissingAmounts,
  "free-monthly": copyPt.ledgerMissingWhole,
  "no-installments": copyPt.ledgerMissingInstallments,
  period: copyPt.ledgerPeriodBackwards,
  "class-outside": copyPt.ledgerClassOutside,
  "class-past": copyPt.ledgerClassFromToday,
  "class-later": copyPt.ledgerSwapNotYet,
  "class-planned": copyPt.ledgerClassNotOpen,
  stage: copyPt.ledgerMissingStage,
  "received-later": copyPt.ledgerReceivedLater,
};
function missingWords({ kind, what, name }: Missing): string {
  if (what === "book") return copyPt.ledgerMissingBook;
  if (what === "reason") return formatMessage(copyPt.ledgerMissingReason, name);
  if (name) return formatMessage(copyPt.ledgerMissingAmountOf, name);
  return kind === "OTHER" ? copyPt.ledgerMissingLooseAmount : copyPt.ledgerMissingFeeAmount;
}

function FootNote({
  missing,
  line,
  onWithout,
}: {
  missing: string | null;
  /** The line it is missing from. */
  line: string | null;
  /** Saves the rest now, and leaves the contract to be written later. */
  onWithout: (() => void) | null;
}): ReactElement {
  const { failure, dismiss } = useStore();
  if (failure === "signed-out") return <SessionExpired onSignedIn={dismiss} />;
  if (failure)
    return (
      <p data-failed role="alert">
        {failure === "failed" ? copyPt.ledgerSaveFailed : failure.text}
      </p>
    );
  if (onWithout)
    return (
      <p>
        {missing}{" "}
        <button className={styles.again} onClick={onWithout} type="button">
          {copyPt.saveUncontracted}
        </button>
      </p>
    );
  if (!missing || !line) return <p>{missing}</p>;
  return (
    <p>
      <button
        className={styles.again}
        onClick={(event) => focusLine(event.currentTarget.closest("form"), line)}
        type="button"
      >
        {missing}
      </button>
    </p>
  );
}

/** A class only suggested is not something the person would lose by closing. */
function typed(state: SheetState): SheetState {
  return state.goingByHand
    ? state
    : { ...state, going: null, classes: state.going ? [] : state.classes };
}

/** A class that began with the enrollment keeps beginning with it when the start is corrected. */
function withFirstDay(before: SheetState, after: SheetState): SheetState {
  const [was, is] = [enrollmentFrom(before).start, enrollmentFrom(after).start];
  if (was === is || before.classes !== after.classes || after.known) return after;
  const room = after.going?.room;
  if (room) {
    const [first, now] = [firstDayIn(room, was), firstDayIn(room, is)];
    return {
      ...after,
      classes: after.classes.map((stay) => (stay.from === first ? { ...stay, from: now } : stay)),
    };
  }
  return {
    ...after,
    classes: after.classes.map((stay) => (stay.from === was ? { ...stay, from: is } : stay)),
  };
}
