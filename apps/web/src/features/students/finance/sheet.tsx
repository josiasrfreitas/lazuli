"use client";
import { useCallback, useEffect, useState, type ReactElement, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { Button, DialogTitle } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { forgetTyped, keepTyped, typedDraft } from "~/lib/typed-drafts";
import { formatMessage } from "../../../i18n/format-message";
import { SessionExpired } from "../../shared/session-expired";
import copyPt from "../../../i18n/pt";
import { Conditions, Continuity } from "./sheet-parts";
import { SheetRows } from "./sheet-rows";
import {
  enrollmentFrom,
  extrasOf,
  firstDayIn,
  initialSheet,
  ledgerFrom,
  outsideRoom,
  sheetTotals,
  tuitionIn,
  unfinished,
  withAgreement,
  withOffer,
  type SheetState,
  type SheetTotals,
} from "./sheet-state";
import { useSchoolTerms } from "./school-terms";
import { useLedger, useStore, type SheetTarget } from "./store";
import { KIND_LABEL, enrollmentName, plural } from "./texts";
import styles from "./sheet.module.css";

const TITLE = {
  new: copyPt.ledgerNewEnrollment,
  fix: copyPt.enrollment,
  renew: copyPt.ledgerRenewEnrollment,
};
const ACTION = {
  new: copyPt.ledgerCreateEnrollment,
  fix: copyPt.ledgerSaveEnrollment,
  renew: copyPt.ledgerRenewEnrollment,
};

/** Kept while the person is on another page; the draft of the page itself goes away with it. */
const AWAY = "sheet:new";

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
  const { openSheet, save, saving, locked, readOnly, draft, setDraft, open, studentName, today } =
    useStore();
  const ledger = useLedger();
  const { mode, enrollmentId } = target;
  const router = useRouter();
  const [initial] = useState(() => initialSheet(ledger, target, today));
  const [state, write] = useState<SheetState>(() => {
    if (draft?.target.mode === mode && draft.target.enrollmentId === enrollmentId)
      return draft.state;
    const away = mode === "new" ? typedDraft(ledger.studentId, AWAY) : null;
    if (away) return away.value as SheetState;
    return target.combine ? withAgreement(initial, true, true) : initial;
  });
  const setState = useCallback(
    (change: (now: SheetState) => SheetState): void =>
      write((now) => withFirstDay(now, change(now))),
    [],
  );
  const fixing = mode === "fix";
  const dirty =
    JSON.stringify(typed(state)) !== JSON.stringify(typed(withOffer(initial, state.offer)));
  const offer = useSchoolTerms(mode === "new" || target.combine === true);
  const fresh = state.agreed && state.offer === null;
  useEffect(() => {
    if (fresh && offer.terms) setState((now) => withOffer(now, offer.terms));
  }, [fresh, offer.terms, setState]);
  const totals = sheetTotals(state);
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const close = (): void => {
    const { back, ...here } = target;
    setDraft(dirty ? { target: here, state } : null);
    if (mode === "new") forgetTyped(ledger.studentId, AWAY);
    if (back) {
      if (dirty) keepTyped(ledger.studentId, AWAY, { seen: null, value: state });
      router.push(back);
    }
    openSheet(null);
  };
  useEffect(() => {
    closer.current = close;
  });
  const payerMissing =
    state.agreed && !ledger.details.payer && !source?.contractId && state.payer === null;
  const half = unfinished(state, initial);
  let missing: string | null = null;
  if (half) missing = formatMessage(copyPt.ledgerStillToFill, KIND_LABEL[half.kind]);
  else if (payerMissing) missing = copyPt.chargePayerMissing;
  const blocked = missing !== null || outsideRoom(state) !== null;
  const submit = (): void => {
    const name = enrollmentName(enrollmentFrom(state, source));
    const was = source ? enrollmentName(source) : name;
    const total = money(totals.total);
    const text = {
      new: formatMessage(copyPt.ledgerDidCreate, name, total),
      fix: formatMessage(copyPt.ledgerDidFix, was, total),
      renew: formatMessage(copyPt.ledgerDidRenew, was, name, total),
    }[mode];
    // The move enters the class of a renewal, so it is not written twice.
    const written = state.going?.room ? { ...state, classes: [] } : state;
    save(
      ledgerFrom(ledger, written, target),
      text,
      () => {
        setDraft(null);
        if (mode === "new") forgetTyped(ledger.studentId, AWAY);
        openSheet(null);
        open({ kind: "enrollment", id: state.id });
      },
      extrasOf(state),
    );
  };
  return (
    <form
      className={styles.sheet}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && !blocked) submit();
      }}
    >
      <div className={styles.rail}>
        <header>
          <DialogTitle className={styles.title}>
            {TITLE[mode]} {source ? enrollmentName(source) : ""}
          </DialogTitle>
          <p>{studentName}</p>
        </header>
        <div className={styles.conditions}>
          <Conditions
            awaitingTerms={offer.loading}
            contractId={source?.contractId ?? null}
            mode={mode}
            setState={setState}
            state={state}
          />
          {mode === "renew" ? <Continuity setState={setState} state={state} /> : null}
        </div>
        <Total before={fixing ? sheetTotals(initial) : null} totals={totals} />
      </div>
      <div className={styles.stage}>
        <SheetRows fixing={fixing} setState={setState} state={state} />
        <footer>
          {readOnly && !missing ? (
            <p>{copyPt.ledgerReadOnly}</p>
          ) : (
            <FootNote fixing={fixing} missing={missing} state={state} />
          )}
          <Button disabled={saving} onClick={close} size="sm" type="button" variant="ghost">
            {dirty ? copyPt.ledgerKeepDraft : copyPt.close}
          </Button>
          <Button
            disabled={readOnly || blocked || (fixing && !dirty)}
            loading={saving}
            size="sm"
            type="submit"
          >
            {ACTION[mode]}
          </Button>
        </footer>
      </div>
    </form>
  );
}

function Total({
  totals,
  before,
}: {
  totals: SheetTotals;
  before: SheetTotals | null;
}): ReactElement {
  return (
    <div aria-live="polite" className={styles.total}>
      <dl>
        <div>
          <dt>{plural(totals.count, [copyPt.ledgerTuitionOne, copyPt.formatTuitionCount])}</dt>
          <dd>{money(totals.tuition)}</dd>
        </div>
        {totals.extras.map(({ id, kind, name, cents }) => (
          <div key={id}>
            <dt>
              {kind === "MATERIAL" ? `${KIND_LABEL[kind]} ${name}` : name || KIND_LABEL[kind]}
            </dt>
            <dd>{money(cents)}</dd>
          </div>
        ))}
        {totals.received > 0 ? (
          <div>
            <dt>{copyPt.ledgerAlreadyReceived}</dt>
            <dd>{money(totals.received)}</dd>
          </div>
        ) : null}
      </dl>
      <p>
        <span>{copyPt.ledgerEnrollmentTotal}</span>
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
}: {
  state: SheetState;
  fixing: boolean;
  missing: string | null;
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
  if (tuitionIn(state.rows).length > 0 && !state.monthly) text = copyPt.ledgerNoAmountYet;
  if (loose > 0) text = plural(loose, [copyPt.ledgerLooseGoesOne, copyPt.ledgerLooseGoesMany]);
  return <p>{missing ?? text}</p>;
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
  if (was === is || before.classes !== after.classes) return after;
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
