"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  TERM_NAMES,
  accountOf,
  classNow,
  creditOf,
  currentTerms,
  movableTuition,
  shiftTuition,
  takesMoney,
  tuitionOf,
  type DateReading,
  type Kept,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RecordSignature, UndoSignature } from "../../renewal-central/signature";
import { ContractBooks } from "./contract-books";
import { WHY_LABEL, WhyChanged, owedOf, whyFacts } from "./edit-parts";
import { AgreeTuition, ChangeClass, EditContract, OpenContract } from "./enrollment-ways";
import { hasFullScholarship } from "./scholarship";
import { MonthStep } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { withReason } from "./reason";
import { RiskSignal, SignalRisk } from "./panel-risk";
import { staysWords } from "./stays";
import { useLedger, useProposal, useStore } from "./store";
import { signedPlanWords } from "../../shared/signed-plan";
import { TERM_LABEL, enrollmentTitle, movedWords, plural } from "./texts";
import { useWarmRenewal } from "./warm-renewal";
import styles from "./panel.module.css";

type Draft = {
  months: number;
  /** Why overdue ones go to a day ahead. */
  why: DateReading;
};
type Shifted = ReturnType<typeof shiftTuition<LedgerFacts>>;

function periodWords({ start, end, endedOn }: LedgerEnrollment): string {
  return endedOn
    ? formatMessage(copyPt.ledgerPeriodEnded, date(start), date(end), date(endedOn))
    : formatMessage(copyPt.inicioAnswerMonths, date(start), date(end));
}

/** What was agreed, always at hand; the due dates go back or ahead right here. */
export function EnrollmentPanel({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { save, today } = useStore();
  const ledger = useLedger();
  const [draft, setDraft] = useState<Draft>({ months: 0, why: "more" });
  const set = (patch: Partial<Draft>): void => setDraft((now) => ({ ...now, ...patch }));
  const reading = (why: DateReading): Shifted =>
    shiftTuition(ledger, {
      enrollmentId: enrollment.id,
      months: draft.months,
      today,
      reading: why,
    });
  const shifted = reading(draft.why);
  const moved = shifted?.moved;
  useProposal(moved ? shifted.ledger : null);
  const title = enrollmentTitle(enrollment, ledger);
  const submit = (): void => {
    if (!moved) return;
    const why = shifted.asked.length > 0 ? WHY_LABEL[draft.why] : "";
    const did = `${title}: ${movedWords(moved).replace(/\.$/u, "")}`;
    save(shifted.ledger, { text: withReason(did, why) });
  };
  const ended = enrollment.endedOn;
  const credit = creditOf(enrollment);
  const own = ledger.charges.filter(({ enrollmentId }) => enrollmentId === enrollment.id);
  const stillOwed = owedOf(ledger, { rows: own, today });
  return (
    <Panel
      aside={moved ? undefined : <Ways enrollment={enrollment} />}
      leaves="closed"
      note={periodWords(enrollment)}
      onSubmit={submit}
      ready={Boolean(moved)}
      saves
      sentence={moved ? copyPt.ledgerInPencil : ""}
      title={title}
      {...(moved ? { action: copyPt.saveTransferToReview } : {})}
    >
      <RiskSignal enrollment={enrollment} quiet={Boolean(moved)} />
      {credit > 0 ? (
        <Line label={copyPt.ledgerCreditToReturn} strong>
          {money(credit)}
        </Line>
      ) : null}
      <Classes enrollment={enrollment} />
      {ended ? null : (
        <Shift
          draft={draft}
          enrollmentId={enrollment.id}
          reading={reading}
          set={set}
          shifted={shifted}
        />
      )}
      <Agreement charged={!hasFullScholarship(ledger, enrollment)} enrollment={enrollment} />
      {ended && stillOwed > 0 ? (
        <p className={styles.quiet}>{formatMessage(copyPt.ledgerOpenHere, money(stillOwed))}</p>
      ) : null}
      <ContractBooks contractId={enrollment.contractId} loose={!ended} />
    </Panel>
  );
}

/** None can go back or ahead with the others: says why, instead of leaving without a word. */
function Unmovable({ kept }: { kept: readonly Kept[] }): ReactElement {
  const why = staysWords(kept, "date");
  return (
    <section className={styles.part}>
      <h3>{copyPt.ledgerShiftNone}</h3>
      <p className={styles.quiet}>
        {why ? `${why} ${copyPt.ledgerShiftEach}` : copyPt.ledgerShiftSettled}
      </p>
    </section>
  );
}

function Moved({
  moved,
  stays,
}: {
  moved: NonNullable<NonNullable<Shifted>["moved"]>;
  stays: string | null | undefined;
}): ReactElement {
  return (
    <p aria-live="polite" className={styles.ask}>
      {formatMessage(copyPt.ledgerFirstGoes, date(moved.from), date(moved.to))}{" "}
      {formatMessage(
        moved.endMoved ? copyPt.ledgerEndFollows : copyPt.ledgerEndStays,
        date(moved.end),
      )}{" "}
      {stays}
    </p>
  );
}

/** What the installments already recalculated ask, and what is left over in them. */
function Recalculated({
  shifted: { asked, surplus },
  reading,
  value,
  onChange,
}: {
  shifted: NonNullable<Shifted>;
  reading: (why: DateReading) => Shifted;
  value: DateReading;
  onChange: (why: DateReading) => void;
}): ReactElement {
  const { today } = useStore();
  const ledger = useLedger();
  const readAs = (why: DateReading): LedgerFacts => reading(why)?.ledger ?? ledger;
  return (
    <>
      {asked.length > 0 ? (
        <WhyChanged
          {...whyFacts(
            { before: ledger, more: readAs("more"), wrong: readAs("wrong") },
            { asked, today },
          )}
          onChange={onChange}
          value={value}
        />
      ) : null}
      {surplus > 0 ? (
        <Notice>{formatMessage(copyPt.ledgerRecalcSurplus, money(surplus))}</Notice>
      ) : null}
    </>
  );
}

/** Every open installment goes back or ahead together, and the end of the period with them. */
function Shift({
  enrollmentId,
  draft,
  set,
  shifted,
  reading,
}: {
  enrollmentId: string;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  shifted: Shifted;
  reading: (why: DateReading) => Shifted;
}): ReactElement | null {
  const { today } = useStore();
  const ledger = useLedger();
  const { rows, kept } = movableTuition(ledger, enrollmentId);
  const hasTuition = tuitionOf(ledger.charges, enrollmentId).length > 0;
  const [first] = rows;
  if (!first) return hasTuition ? <Unmovable kept={kept} /> : null;
  const stays = shifted && staysWords(shifted.kept, "date");
  const moved = shifted?.moved;
  return (
    <section className={styles.part}>
      <h3>{plural(rows.length, [copyPt.ledgerShiftOne, copyPt.ledgerShiftMany])}</h3>
      <MonthStep
        idle={formatMessage(copyPt.ledgerFirstDue, date(first.due))}
        label={copyPt.ledgerShiftLabel}
        onChange={(months) => set({ months })}
        value={draft.months}
      />
      {moved ? (
        <Moved moved={moved} stays={stays} />
      ) : (
        <p className={styles.quiet}>
          {stays || formatMessage(copyPt.ledgerNominalSum, money(owedOf(ledger, { rows, today })))}
        </p>
      )}
      {shifted ? (
        <Recalculated
          onChange={(why) => set({ why })}
          reading={reading}
          shifted={shifted}
          value={draft.why}
        />
      ) : null}
    </section>
  );
}

/** The day it was signed, and what was signed once the plan is another; recorded and undone here. */
function Signed({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement | null {
  const contract = useLedger().details.contracts[enrollment.id];
  const { contractId } = enrollment;
  if (!contract || !contractId) return null;
  const { signedOn, signedPlan, signatureVersion: version } = contract;
  if (!signedOn)
    return (
      <p className={styles.signed}>
        <span>{copyPt.renewalUnsigned}</span>
        <RecordSignature
          contractId={contractId}
          label={copyPt.record2}
          version={version}
          way="secondary"
        />
      </p>
    );
  return (
    <>
      <p className={styles.signed}>
        <span>
          {formatMessage(
            signedPlan && signedPlan !== "unknown"
              ? copyPt.ledgerSignedChanged
              : copyPt.ledgerSignedOn,
            date(signedOn),
          )}
        </span>
        <UndoSignature contractId={contractId} version={version} way="secondary" />
      </p>
      {signedPlan ? <p className={styles.quiet}>{signedPlanWords(signedPlan)}</p> : null}
    </>
  );
}

function Ways({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { open, openSheet } = useStore();
  const warmRenewal = useWarmRenewal();
  const { id } = enrollment;
  return (
    <>
      <div className={styles.pair}>
        <Button
          onClick={() => openSheet({ mode: "renew", enrollmentId: id })}
          onFocus={warmRenewal}
          onPointerEnter={warmRenewal}
          size="sm"
          type="button"
          variant="secondary"
        >
          {copyPt.renew}
        </Button>
        {enrollment.endedOn ? null : (
          <Button
            onClick={() => open({ kind: "close", id })}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copyPt.endAction}
          </Button>
        )}
        <SignalRisk enrollment={enrollment} />
      </div>
    </>
  );
}

function Classes({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { today } = useStore();
  const { classes, endedOn, end } = enrollment;
  const now = classNow(enrollment, today);
  const over = endedOn !== null || end < today;
  return (
    <section className={styles.part}>
      <h3>{copyPt.class}</h3>
      {classes.map((stay) => (
        <Line key={stay.id} label={stay.name} strong={classes.length > 1 && stay.id === now?.id}>
          {formatMessage(copyPt.formatSince3, date(stay.from))}
        </Line>
      ))}
      {over ? null : <ChangeClass enrollmentId={enrollment.id} some={classes.length > 0} />}
      {over && classes.length === 0 ? <p className={styles.quiet}>{copyPt.noClass}</p> : null}
    </section>
  );
}

function Terms({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  const { monthly } = enrollment;
  const terms = currentTerms(enrollment);
  const none = TERM_NAMES.every((name) => !terms[name]);
  return (
    <>
      <Line label={copyPt.tuitionPayment}>{monthly ? money(monthly) : copyPt.ledgerNotAgreed}</Line>
      {TERM_NAMES.filter((name) => terms[name]).map((name) => (
        <Line key={name} label={TERM_LABEL[name]}>
          {money(terms[name] ?? 0)}
        </Line>
      ))}
      {none && monthly ? <p className={styles.quiet}>{copyPt.ledgerNothingAdded}</p> : null}
    </>
  );
}

/** What is asked for each installment; the whole contract changes where it is reviewed first. */
function Agreement({
  enrollment,
  charged,
}: {
  enrollment: LedgerEnrollment;
  charged: boolean;
}): ReactElement {
  const { agreed, contractId, endedOn } = enrollment;
  const current = endedOn ? null : contractId;
  return (
    <section className={styles.part}>
      <h3>{copyPt.contract}</h3>
      <Signed enrollment={enrollment} />
      {agreed || endedOn ? null : <AgreeTuition enrollmentId={enrollment.id} />}
      {agreed && charged ? <Terms enrollment={enrollment} /> : null}
      {agreed && !charged ? <FullScholarship enrollmentId={enrollment.id} /> : null}
      {current ? (
        <div className={styles.choices}>
          <EditContract enrollment={enrollment} label={copyPt.editContract} tab="terms" />
          <OpenContract contractId={current} />
        </div>
      ) : null}
    </section>
  );
}

/** A tuition agreed apart from the scholarship is still owed. */
function FullScholarship({ enrollmentId }: { enrollmentId: string }): ReactElement {
  const { today } = useStore();
  const ledger = useLedger();
  const rows = tuitionOf(ledger.charges, enrollmentId).filter((row) =>
    takesMoney(accountOf(ledger, row)),
  );
  return (
    <p className={styles.quiet}>
      {rows.length === 0
        ? copyPt.ledgerFullScholarshipPanel
        : plural(rows.length, [
            copyPt.ledgerFullScholarshipOwesOne,
            copyPt.ledgerFullScholarshipOwesMany,
            money(owedOf(ledger, { rows, today })),
          ])}
    </p>
  );
}

export function StartPanel(): ReactElement {
  const { open, openSheet } = useStore();
  const some = useLedger().charges.length > 0;
  return (
    <Panel
      closable={false}
      note={some ? copyPt.ledgerStartSomeNote : copyPt.ledgerStartNote}
      title={some ? copyPt.ledgerStartSome : copyPt.ledgerStart}
    >
      <button
        className={styles.route}
        onClick={() => openSheet({ mode: "new", enrollmentId: null })}
        type="button"
      >
        <strong>{copyPt.ledgerStartEnrollment}</strong>
        <span>{copyPt.ledgerStartEnrollmentNote}</span>
      </button>
      <button className={styles.route} onClick={() => open({ kind: "add" })} type="button">
        <strong>{copyPt.ledgerStartCharge}</strong>
        <span>{copyPt.ledgerStartChargeNote}</span>
      </button>
    </Panel>
  );
}
