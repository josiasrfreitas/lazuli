"use client";
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { hasReceipt, type LedgerKind } from "@lazuli/domain/student-ledger";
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
import {
  discountOver,
  enrollmentFrom,
  firstDayIn,
  initialSheet,
  outsideRoom,
  sheetTotals,
  tuitionIn,
  unfinished,
  withAgreement,
  withOffer,
  type Missing,
  type SheetState,
  type SheetTotals,
} from "./sheet-state";
import { payerLacks } from "./payer";
import { forgetSheet, keepSheet, sheetDraft } from "./sheet-draft";
import { useSchoolTerms } from "./school-terms";
import { blockedBy, chargesSomeone, savingOf, type Blocked } from "./sheet-save";
import { useLedger, useStore, type SheetTarget } from "./store";
import { enrollmentName, plural, tooMuchWords } from "./texts";
import styles from "./sheet.module.css";

const TITLE = {
  new: copyPt.ledgerNewEnrollment,
  fix: copyPt.enrollment,
};
const ACTION = {
  new: copyPt.ledgerCreateEnrollment,
  fix: copyPt.ledgerSaveEnrollment,
  renew: copyPt.ledgerRenewEnrollment,
};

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
  const store = useStore();
  const { openSheet, save, saving, readDraft, open, studentName, today } = store;
  const { failure, dismiss } = store;
  const ledger = useLedger();
  const { mode, enrollmentId } = target;
  const router = useRouter();
  const [initial] = useState(() => initialSheet(ledger, target, today));
  const [known] = useState(() => new Set(initial.rows.map(({ id }) => id)));
  const [state, write] = useState<SheetState>(() => {
    const draft = sheetDraft(ledger.studentId, target);
    if (draft) return draft.state;
    return initial;
  });
  const setState = useCallback(
    (change: (now: SheetState) => SheetState): void =>
      write((now) => withFirstDay(now, change(now))),
    [],
  );
  const fixing = mode === "fix";
  // A new and a renewed enrollment are saved; a corrected one still only shows.
  const readOnly = fixing && store.readOnly;
  // What was refused is no longer what is written here.
  const refused = useRef<SheetState | null>(null);
  useEffect(() => {
    if (!failure) refused.current = null;
    else if (!refused.current) refused.current = state;
    else if (refused.current !== state) dismiss();
  }, [failure, state, dismiss]);
  const dirty =
    JSON.stringify(typed(state)) !== JSON.stringify(typed(withOffer(initial, state.offer)));
  const offer = useSchoolTerms(
    mode === "new" ||
      // A full scholarship has no amount written anywhere, so the school's is where it starts.
      (mode === "renew" && initial.monthly === null),
  );
  const fresh = state.agreed && state.offer === null;
  useEffect(() => {
    if (fresh && offer.terms) setState((now) => withOffer(now, offer.terms));
  }, [fresh, offer.terms, setState]);
  const totals = sheetTotals(state);
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const close = (): void => {
    readDraft();
    if (target.back) router.push(target.back);
    openSheet(null);
  };
  useEffect(() => {
    closer.current = close;
  });
  // Kept as it is typed: leaving the page by any way finds it here, and the browser asks first.
  const { studentId } = ledger;
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current) return;
    if (dirty) keepSheet(studentId, { target, state });
    else forgetSheet(studentId, target);
  }, [dirty, state, studentId, target]);
  // The first time, this arrives after the frame, which then had no field to begin at.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!form.current?.contains(document.activeElement))
      form.current?.querySelector<HTMLInputElement>("#mensalidade")?.focus();
  }, []);
  const payerMissing =
    chargesSomeone(state) && !ledger.details.payer && !source?.contractId
      ? payerLacks(state.payer)
      : null;
  const half = unfinished(state, initial);
  const problem = fixing ? null : blockedBy(state);
  const tooMuch = discountOver(state);
  let missing: string | null = null;
  if (half) missing = missingWords(half);
  else if (problem === "discount") missing = tooMuch && tooMuchWords(tooMuch);
  else if (problem) missing = PROBLEM[problem];
  else if (payerMissing) missing = payerMissing;
  const blocked = missing !== null || outsideRoom(state) !== null;
  const submit = (sent: SheetState): void => {
    if (saving || fixing) return;
    const name = enrollmentName(enrollmentFrom(sent, undefined));
    const { total } = sheetTotals(sent);
    let did = formatMessage(copyPt.ledgerDidCreate, name);
    if (sent.known) did = formatMessage(copyPt.ledgerDidAgree, name);
    else if (mode === "renew" && source)
      did = formatMessage(copyPt.ledgerDidRenew, enrollmentName(source), name);
    const { next, extras } = savingOf(ledger, { state: sent, target });
    save(
      next,
      total > 0 ? `${did}, ${money(total)}` : did,
      () => {
        openSheet(null);
        open({ kind: "enrollment", id: sent.id });
      },
      {
        ...extras,
        // Also when the person left before the answer, or it would be offered to be saved again.
        saved: () => {
          recorded.current = true;
          forgetSheet(studentId, target);
          readDraft();
        },
      },
    );
  };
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
      <div className={styles.rail}>
        <header>
          <DialogTitle className={styles.title}>
            {mode === "renew"
              ? formatMessage(
                  copyPt.ledgerRenewTo,
                  enrollmentName(enrollmentFrom(state, undefined)),
                )
              : state.known
                ? formatMessage(
                    copyPt.ledgerAgreeTitle,
                    enrollmentName(enrollmentFrom(state, undefined)),
                  )
                : `${TITLE[mode]} ${source ? enrollmentName(source) : ""}`.trim()}
          </DialogTitle>
          <p>
            {mode === "renew" && source
              ? formatMessage(copyPt.ledgerAfterEnrollment, studentName, enrollmentName(source))
              : studentName}
          </p>
        </header>
        <div className={styles.conditions}>
          <Conditions
            awaitingTerms={offer.loading}
            contractId={source?.contractId ?? null}
            mode={mode}
            setState={setState}
            state={state}
            unset={offer.unset}
          />
          {mode === "renew" ? (
            <Continuity setState={setState} state={state} target={target} />
          ) : null}
        </div>
        <Total before={fixing ? sheetTotals(initial) : null} totals={totals} />
      </div>
      <div className={styles.stage}>
        <SheetRows fixing={fixing} setState={setState} state={state}>
          <ExtraRows
            contractId={source?.contractId ?? null}
            fixing={fixing}
            known={known}
            renewing={mode === "renew"}
            setState={setState}
            state={state}
          />
        </SheetRows>
        <footer>
          {readOnly && !missing ? (
            <p>{copyPt.ledgerReadOnly}</p>
          ) : (
            <FootNote
              fixing={fixing}
              line={half?.id ?? null}
              missing={missing}
              onWithout={
                !half &&
                !state.known &&
                (problem === "monthly" ||
                  problem === "free-monthly" ||
                  problem === "no-installments")
                  ? () => submit(withAgreement(state, false, false))
                  : null
              }
              state={state}
            />
          )}
          <small className={styles.kept} data-on={dirty || undefined}>
            {copyPt.ledgerDraftLasts}
          </small>
          <Button disabled={saving} onClick={close} size="sm" type="button" variant="ghost">
            {dirty ? copyPt.ledgerKeepDraft : copyPt.close}
          </Button>
          <Button
            disabled={readOnly || blocked || (fixing && !dirty)}
            loading={saving}
            size="sm"
            type="submit"
          >
            {state.known ? copyPt.ledgerAgreeAction : ACTION[mode]}
          </Button>
        </footer>
      </div>
    </form>
  );
}

const PROBLEM: Record<Exclude<Blocked, "discount">, string> = {
  monthly: copyPt.ledgerMissingMonthly,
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

const EXTRA_WORDS: [LedgerKind, readonly [string, string]][] = [
  ["MATERIAL", [copyPt.ledgerOneBook, copyPt.formatBooks]],
  ["ENROLLMENT_FEE", [copyPt.enrollmentFee, copyPt.ledgerManyFees]],
  ["OTHER", [copyPt.ledgerOneLoose, copyPt.ledgerManyLoose]],
];
/** One line for each kind: which book is which is already beside it. */
function linesOf({ count, tuition, extras, received, free }: SheetTotals): [string, string][] {
  const lines: [string, string][] = [
    [
      free
        ? copyPt.fullScholarship
        : plural(count, [copyPt.ledgerTuitionOne, copyPt.formatTuitionCount]),
      money(tuition),
    ],
  ];
  for (const [kind, words] of EXTRA_WORDS) {
    const some = extras.filter((row) => row.kind === kind);
    const cents = some.reduce((all, row) => all + row.cents, 0);
    const open = some.filter((row) => row.open).length;
    const label = plural(some.length, words);
    if (some.length === 0) continue;
    if (open === some.length) lines.push([label, copyPt.ledgerNoAmount]);
    else
      lines.push([
        open > 0 ? formatMessage(copyPt.ledgerSomeNoAmount, label, open) : label,
        money(cents),
      ]);
  }
  if (received > 0) lines.push([copyPt.ledgerAlreadyReceived, money(received)]);
  return lines;
}

function Total({
  totals,
  before,
}: {
  totals: SheetTotals;
  before: SheetTotals | null;
}): ReactElement {
  const partial = totals.extras.some(({ open }) => open);
  return (
    <div aria-live="polite" className={styles.total}>
      <dl>
        {linesOf(totals).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        <span>{partial ? copyPt.ledgerTotalSoFar : copyPt.ledgerEnrollmentTotal}</span>
        <strong key={totals.total}>{money(totals.total)}</strong>
        {totals.onTime === totals.total ? null : (
          <small>{formatMessage(copyPt.ledgerAlwaysOnTime, money(totals.onTime))}</small>
        )}
        {before && before.total !== totals.total ? (
          <small>{formatMessage(copyPt.ledgerBefore, money(before.total))}</small>
        ) : null}
      </p>
    </div>
  );
}

function FootNote({
  state,
  fixing,
  missing,
  line,
  onWithout,
}: {
  state: SheetState;
  fixing: boolean;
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
  const loose = state.loose.length;
  let text: string = fixing ? copyPt.ledgerReceiptsFollow : "";
  if (fixing && tuitionIn(state.rows).length > 0 && !state.monthly) text = copyPt.ledgerNoAmountYet;
  if (loose > 0) text = plural(loose, [copyPt.ledgerLooseGoesOne, copyPt.ledgerLooseGoesMany]);
  if (onWithout)
    return (
      <p>
        {missing}{" "}
        <button className={styles.again} onClick={onWithout} type="button">
          {copyPt.saveUncontracted}
        </button>
      </p>
    );
  if (!missing || !line) return <p>{missing ?? text}</p>;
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
  const [was, is] = [
    enrollmentFrom(before, undefined).start,
    enrollmentFrom(after, undefined).start,
  ];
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
