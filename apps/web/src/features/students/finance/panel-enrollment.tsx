"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  TERM_NAMES,
  classNow,
  creditOf,
  currentTerms,
  openTuition,
  shiftTuition,
  withMonthly,
  withTerms,
  type Charge,
  type DateReading,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerTerms,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { WHY_LABEL, WhyChanged, whyFacts } from "./edit-parts";
import { ClassPick, useRooms } from "./class-pick";
import { Choice, DateBox, Field, Money, MonthStep } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { withReason } from "./reason";
import { RiskSignal, SignalRisk } from "./panel-risk";
import { staysWords } from "./stays";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { signedPlanWords } from "../../shared/signed-plan";
import { TERM_LABEL, enrollmentTitle, movedWords, plural } from "./texts";
import { useWarmRenewal } from "./warm-renewal";
import styles from "./panel.module.css";

type Swap = { classId: string; from: string };
type Draft = {
  monthly: number | null;
  terms: LedgerTerms;
  reach: "now" | "all";
  months: number;
  /** Why overdue ones go to a day ahead. */
  why: DateReading;
  swap: Swap | null;
};
type Changes = { terms: boolean; monthly: boolean; moved: boolean; swap: boolean };

type Shifted = ReturnType<typeof shiftTuition<LedgerFacts>>;
function shiftOf(
  ledger: LedgerFacts,
  input: { enrollment: LedgerEnrollment; draft: Draft; today: string; why: DateReading },
): Shifted {
  const { enrollment, draft, today, why } = input;
  const { months } = draft;
  return shiftTuition(ledger, { enrollmentId: enrollment.id, months, today, reading: why });
}

function withDraft(
  ledger: LedgerFacts,
  enrollment: LedgerEnrollment,
  { draft, today, stay }: { draft: Draft; today: string; stay: { id: string; name: string } },
): { next: LedgerFacts; shifted: Shifted; changes: Changes } {
  const { monthly, terms } = draft;
  const swap = draft.swap?.classId ? draft.swap : null;
  const agreed = currentTerms(enrollment);
  const from = draft.reach === "all" ? null : today;
  const shifted = shiftOf(ledger, { enrollment, draft, today, why: draft.why });
  const changes: Changes = {
    terms: TERM_NAMES.some((name) => terms[name] !== agreed[name]),
    monthly: monthly !== null && monthly !== enrollment.monthly,
    moved: shifted !== null,
    swap: swap !== null,
  };
  const base = shifted?.ledger ?? ledger;
  const charges =
    changes.monthly && monthly !== null
      ? withMonthly(base.charges, { enrollment, monthly, from })
      : base.charges;
  const change = (item: LedgerEnrollment): LedgerEnrollment => {
    let next = changes.terms ? withTerms(item, terms, from) : item;
    if (changes.monthly)
      next = {
        ...next,
        monthly,
        former: item.monthly ? [...item.former, item.monthly] : item.former,
      };
    if (swap) next = { ...next, classes: withClass(next, { ...swap, ...stay }) };
    return next;
  };
  return {
    next: {
      ...base,
      charges,
      enrollments: base.enrollments.map((item) =>
        item.id === enrollment.id ? change(item) : item,
      ),
    },
    shifted,
    changes,
  };
}
/** The class before ends where the new one begins. */
function withClass(
  { classes }: LedgerEnrollment,
  added: Swap & { id: string; name: string },
): LedgerEnrollment["classes"] {
  const { id, classId, name, from } = added;
  return [
    ...classes.map((stay) =>
      stay.from < from && (stay.to === null || stay.to > from) ? { ...stay, to: from } : stay,
    ),
    { id, classId, name, from, to: null },
  ];
}

/** What was agreed, always at hand: change a value here and the installments answer in the list. */
export function EnrollmentPanel({
  enrollment,
  closable,
}: {
  enrollment: LedgerEnrollment;
  closable: boolean | "narrow";
}): ReactElement {
  const { save, today } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const [draft, setDraft] = useState<Draft>({
    monthly: enrollment.monthly,
    terms: currentTerms(enrollment),
    reach: "now",
    months: 0,
    why: "more",
    swap: null,
  });
  const set = (patch: Partial<Draft>): void => setDraft((now) => ({ ...now, ...patch }));
  const tuition = openTuition(ledger.charges, enrollment.id);
  const { swap } = draft;
  const swapName = ledger.classes.find(({ id }) => id === swap?.classId)?.name ?? "";
  const { next, shifted, changes } = withDraft(ledger, enrollment, {
    draft,
    today,
    stay: { id: newId(0), name: swapName },
  });
  const agreementChanged = changes.terms || changes.monthly;
  const changed = agreementChanged || changes.moved || changes.swap;
  useProposal(changed ? next : null);
  const title = enrollmentTitle(enrollment);
  const onlySwap = changes.swap && !agreementChanged;
  let text = formatMessage(copyPt.ledgerDidChangeTerms, title);
  let sentence: string = copyPt.ledgerPaidStay;
  if (shifted?.moved) {
    const why = shifted.asked.length > 0 ? WHY_LABEL[draft.why] : "";
    sentence = copyPt.ledgerInPencil;
    text = withReason(`${title}: ${movedWords(shifted.moved).replace(/\.$/u, "")}`, why);
  } else if (onlySwap && swap) {
    sentence = copyPt.ledgerSameEnrollment;
    text = formatMessage(copyPt.ledgerDidSwap, title, swapName, date(swap.from));
  }
  const ended = enrollment.endedOn;
  const credit = creditOf(enrollment);
  return (
    <Panel
      aside={changed || swap ? undefined : <Ways enrollment={enrollment} />}
      closable={closable}
      note={
        ended
          ? formatMessage(
              copyPt.ledgerPeriodEnded,
              date(enrollment.start),
              date(enrollment.end),
              date(ended),
            )
          : formatMessage(copyPt.inicioAnswerMonths, date(enrollment.start), date(enrollment.end))
      }
      onSubmit={() => save(next, text)}
      ready={changed && (!swap || swap.classId !== "")}
      // Terms and class are still only shown.
      saves={changes.moved && !agreementChanged && !changes.swap}
      sentence={changed ? sentence : ""}
      title={title}
      {...(changed || swap ? { action: copyPt.saveTransferToReview } : {})}
    >
      <RiskSignal enrollment={enrollment} quiet={changed} />
      {credit > 0 ? (
        <Line label={copyPt.ledgerCreditToReturn} strong>
          {money(credit)}
        </Line>
      ) : null}
      <Classes enrollment={enrollment} onSwap={(value) => set({ swap: value })} swap={swap} />
      {ended ? null : (
        <Shift
          draft={draft}
          enrollment={enrollment}
          set={set}
          shifted={shifted}
          tuition={tuition}
        />
      )}
      <Agreement draft={draft} enrollment={enrollment} set={set} tuition={tuition} />
      {agreementChanged ? (
        <div className={styles.enter}>
          <Choice
            label={copyPt.ledgerAppliesToOpen}
            onChange={(reach) => set({ reach })}
            options={[
              { id: "now", label: copyPt.ledgerFromToday },
              { id: "all", label: copyPt.ledgerAllOverdueToo },
            ]}
            value={draft.reach}
          />
        </div>
      ) : null}
      {tuition.length > 0 && ended ? (
        <p className={styles.quiet}>
          {formatMessage(
            copyPt.ledgerOpenHere,
            money(tuition.reduce((sum, { cents }) => sum + cents, 0)),
          )}
        </p>
      ) : null}
    </Panel>
  );
}

/** Every open installment goes back or ahead together, and the end of the period with them. */
function Shift({
  enrollment,
  tuition,
  draft,
  set,
  shifted,
}: {
  enrollment: LedgerEnrollment;
  tuition: readonly Charge[];
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  shifted: Shifted;
}): ReactElement | null {
  const { today } = useStore();
  const ledger = useLedger();
  const rows = tuition.filter(({ extended }) => !extended);
  const [first] = rows;
  if (!first) return null;
  const asked = shifted?.asked ?? [];
  const reading = (why: DateReading): LedgerFacts =>
    shiftOf(ledger, { enrollment, draft, today, why })?.ledger ?? ledger;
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
        <p aria-live="polite" className={styles.ask}>
          {formatMessage(copyPt.ledgerFirstGoes, date(moved.from), date(moved.to))}{" "}
          {formatMessage(
            moved.endMoved ? copyPt.ledgerEndFollows : copyPt.ledgerEndStays,
            date(moved.end),
          )}{" "}
          {stays}
        </p>
      ) : (
        <p className={styles.quiet}>
          {formatMessage(
            copyPt.ledgerNominalSum,
            money(rows.reduce((sum, { cents }) => sum + cents, 0)),
          )}
        </p>
      )}
      {asked.length > 0 ? (
        <WhyChanged
          {...whyFacts(
            { before: ledger, more: reading("more"), wrong: reading("wrong") },
            asked,
            today,
          )}
          onChange={(why) => set({ why })}
          value={draft.why}
        />
      ) : null}
      {shifted && shifted.surplus > 0 ? (
        <Notice>{formatMessage(copyPt.ledgerRecalcSurplus, money(shifted.surplus))}</Notice>
      ) : null}
    </section>
  );
}

/** The day it was signed, and what was signed once the plan is another. */
function Signed({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement | null {
  const contract = useLedger().details.contracts[enrollment.id];
  if (!contract?.signedOn) return null;
  const { signedOn, signedPlan } = contract;
  return (
    <>
      <p className={styles.ask}>
        {formatMessage(
          signedPlan && signedPlan !== "unknown"
            ? copyPt.ledgerSignedChanged
            : copyPt.ledgerSignedOn,
          date(signedOn),
        )}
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
      <Button
        onClick={() => openSheet({ mode: "fix", enrollmentId: id })}
        size="sm"
        type="button"
        variant="secondary"
      >
        {copyPt.ledgerOpenWhole}
      </Button>
      <div className={styles.pair}>
        <Button
          onClick={() => openSheet({ mode: "renew", enrollmentId: id })}
          onFocus={warmRenewal}
          onPointerEnter={warmRenewal}
          size="sm"
          type="button"
          variant="link"
        >
          {copyPt.renew}
        </Button>
        {enrollment.endedOn ? null : (
          <Button
            onClick={() => open({ kind: "close", id })}
            size="sm"
            type="button"
            variant="link"
          >
            {copyPt.endAction}
          </Button>
        )}
        <SignalRisk enrollment={enrollment} />
      </div>
    </>
  );
}

function Classes({
  enrollment,
  swap,
  onSwap,
}: {
  enrollment: LedgerEnrollment;
  swap: Swap | null;
  onSwap: (swap: Swap | null) => void;
}): ReactElement {
  const { today } = useStore();
  const { classes: options } = useLedger();
  const { classes } = enrollment;
  const rooms = useRooms(enrollment, swap !== null);
  const now = classNow(enrollment, today);
  const some = classes.length > 0;
  return (
    <section className={styles.part}>
      <h3>{copyPt.class}</h3>
      {classes.map((stay) => (
        <Line key={stay.id} label={stay.name} strong={classes.length > 1 && stay.id === now?.id}>
          {formatMessage(copyPt.formatSince3, date(stay.from))}
        </Line>
      ))}
      {swap ? (
        <div className={`${styles.grid} ${styles.enter}`}>
          <Field label={some ? copyPt.newClass : copyPt.ledgerWhichClass} wide>
            {(id) => (
              <ClassPick
                id={id}
                onChange={(classId) => onSwap({ ...swap, classId })}
                options={rooms}
                value={swap.classId}
              />
            )}
          </Field>
          <Field label={copyPt.from}>
            {(id) => (
              <DateBox
                id={id}
                onCommit={(from) => onSwap({ ...swap, from: from || today })}
                value={swap.from}
              />
            )}
          </Field>
          <button className={styles.link} onClick={() => onSwap(null)} type="button">
            {copyPt.ledgerLeaveAsIs}
          </button>
        </div>
      ) : (
        <button
          className={styles.link}
          disabled={options.length === 0}
          onClick={() =>
            onSwap({
              classId: "",
              from: some ? today : enrollment.start,
            })
          }
          type="button"
        >
          {some ? copyPt.renewalChangeRoom : copyPt.ledgerChooseClass}
        </button>
      )}
    </section>
  );
}

function Agreement({
  enrollment,
  draft,
  set,
  tuition,
}: {
  enrollment: LedgerEnrollment;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  tuition: readonly Charge[];
}): ReactElement {
  const { openSheet } = useStore();
  const { monthly, terms } = draft;
  const charged = Boolean(enrollment.monthly) || tuition.length > 0;
  const none = TERM_NAMES.every((name) => !terms[name]);
  return (
    <section className={styles.part}>
      <h3>{copyPt.contract}</h3>
      <Signed enrollment={enrollment} />
      {enrollment.agreed ? null : (
        <button
          className={styles.link}
          onClick={() => openSheet({ mode: "fix", enrollmentId: enrollment.id, combine: true })}
          type="button"
        >
          {copyPt.ledgerAgreeTuition}
        </button>
      )}
      {enrollment.agreed && charged ? (
        <div className={styles.grid}>
          <Field label={copyPt.tuitionPayment}>
            {(id) => (
              <Money id={id} onChange={(value) => set({ monthly: value })} value={monthly} />
            )}
          </Field>
          {TERM_NAMES.map((name) => (
            <Field key={name} label={TERM_LABEL[name]}>
              {(id) => (
                <Money
                  id={id}
                  of={monthly}
                  onChange={(cents) => set({ terms: { ...terms, [name]: cents } })}
                  placeholder={copyPt.ledgerNotAgreed}
                  value={terms[name]}
                />
              )}
            </Field>
          ))}
        </div>
      ) : null}
      {enrollment.agreed && !charged ? (
        <p className={styles.quiet}>{copyPt.ledgerFullScholarshipPanel}</p>
      ) : null}
      {enrollment.agreed && none && enrollment.monthly ? (
        <p className={styles.quiet}>{copyPt.ledgerNothingAdded}</p>
      ) : null}
    </section>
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
