"use client";
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { Input, Switch } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { TERM_NAMES, ledgerSummary } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { settingsSectionsFor } from "../../settings/sections";
import { Few, Choice, DateBox, Field, Money } from "./inputs";
import { PayerPick } from "./payer-pick";
import { Classes, NextClass } from "./sheet-class";
import {
  MAX_COUNT,
  YEAR,
  asFree,
  discountOver,
  enrollmentFrom,
  firstOf,
  isFree,
  replan,
  tuitionIn,
  withAgreement,
  withTerms,
  type SheetState,
  type TooMuch,
} from "./sheet-state";
import { fullMonthly } from "./scholarship";
import { firstOpen } from "./sheet-fix";
import { chargesSomeone, endingToday } from "./sheet-save";
import { recounted } from "./sheet-price";
import { EvenedNote, PriceField, Unfolding, useEvening } from "./sheet-price-fields";
import { useLedger, useStore, type SheetMode, type SheetTarget } from "./store";
import { TERM_LABEL, chargeLabel, plural, tooMuchWords } from "./texts";
import { countText, isWhole } from "./whole-number";
import styles from "./sheet.module.css";

export type Part = {
  state: SheetState;
  setState: (change: (now: SheetState) => SheetState) => void;
};

function Group({
  title,
  layout,
  children,
}: {
  title: string;
  /** "beside" puts the title on the line of its only answer; "plain" leaves it to the labels. */
  layout: "beside" | "plain";
  children: ReactNode;
}): ReactElement {
  return (
    <section className={styles.group} data-layout={layout}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

type School = {
  /** The school's terms are on their way, so an empty field does not say "none" yet. */
  awaitingTerms: boolean;
  /** The school has no terms of its own to offer. */
  unset: boolean;
};

export function Conditions({
  state,
  setState,
  mode,
  contractId,
  period,
  ...school
}: Part &
  School & {
    mode: SheetMode;
    contractId: string | null;
    /** What stands beside the period: see `PeriodNote`. */
    period: ReactNode;
  }): ReactElement {
  const { payer } = useLedger().details;
  // Kept here, so taking the contract out and back does not lose what is being typed.
  const [typing, setTyping] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  return (
    <>
      <PeriodFields setState={setState} state={state}>
        {period}
      </PeriodFields>
      <Refusal at="period" />
      <ClassPart mode={mode} setState={setState} state={state} />
      <Refusal at="class" />
      <section className={styles.extra}>
        {state.known ? null : (
          <label>
            <Switch
              checked={state.agreed}
              onCheckedChange={(next) => setState((now) => withAgreement(now, next))}
            />
            <span>{copyPt.contract}</span>
            {state.agreed ? null : (
              <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>
            )}
          </label>
        )}
        {state.agreed ? (
          <div
            className={styles.agreement}
            data-enter
            onBlur={() => setWriting(false)}
            onInput={() => setWriting(true)}
          >
            <Agreement {...{ setState, setTyping, state, typing, writing }} {...school} />
          </div>
        ) : null}
      </section>
      <Refusal at="contract" />
      {payer || contractId || !chargesSomeone(state) ? null : (
        <PayerPick
          onChange={(next) => setState((now) => ({ ...now, payer: next }))}
          value={state.payer}
        />
      )}
    </>
  );
}

function PeriodFields({ state, setState, children }: Part & { children: ReactNode }): ReactElement {
  const first = firstOf(state);
  const enrollment = enrollmentFrom(state);
  return (
    <Group layout="plain" title={copyPt.period}>
      <div className={styles.four}>
        <Field label={copyPt.home}>
          {(id) => (
            <DateBox
              id={id}
              near={first}
              onCommit={(iso) => setState((now) => ({ ...now, start: iso }))}
              value={enrollment.start}
            />
          )}
        </Field>
        <Field label={copyPt.end}>
          {(id) => (
            <DateBox
              id={id}
              near={enrollment.end}
              onCommit={(iso) => setState((now) => ({ ...now, end: iso }))}
              value={enrollment.end}
            />
          )}
        </Field>
      </div>
      {children}
    </Group>
  );
}

function ClassPart({ state, setState, mode }: Part & { mode: SheetMode }): ReactElement {
  if (state.known) return <OnRecord state={state} />;
  const Section = mode === "renew" ? NextClass : Classes;
  return <Section period={enrollmentFrom(state)} setState={setState} state={state} />;
}

type Count = {
  /** How many installments, while it is typed. */
  typing: string | null;
  setTyping: (change: (now: string | null) => string | null) => void;
};
/** What the contract says: the amount, how many times, and the terms. */
function Agreement({
  state,
  setState,
  writing,
  awaitingTerms,
  unset,
  ...counting
}: Part & Count & School & { writing: boolean }): ReactElement {
  const over = writing ? null : discountOver(state);
  const free = isFree(state);
  const none = TERM_NAMES.every((name) => !state.terms[name]);
  const charged = tuitionIn(state.rows).length > 0;
  return (
    <>
      <MainFields {...counting} free={free} setState={setState} state={state} />
      {charged ? (
        <TermFields {...{ awaitingTerms, over, setState, state }} />
      ) : (
        <NoInstallments free={free} setState={setState} state={state} />
      )}
      {unset ? <NoSchoolTerms /> : null}
      {none && charged && !awaitingTerms ? (
        <p className={styles.quiet}>{copyPt.ledgerNothingCounted}</p>
      ) : null}
      <Scholarship setState={setState} state={state} />
    </>
  );
}

export function MainFields({
  state,
  setState,
  free,
  ...counting
}: Part & Count & { free: boolean }): ReactElement {
  const { typing } = counting;
  const count = tuitionIn(state.rows).length;
  const evening = useEvening(state, setState);
  // On the way to 12 there is a 1, which would take out installments that are staying.
  const uncounted = useRef<SheetState | null>(null);
  const recount = (next: number): void => {
    if (typing === null) uncounted.current = state.fix ? state : null;
    const from = uncounted.current ?? state;
    const first = from.fix ? firstOpen(from) : firstOf(from);
    evening.write(recounted(from, { first, count: next }));
  };
  return (
    <div>
      <div className={styles.three}>
        <PriceField {...{ free, setState, state }} write={evening.write} />
        <Field label={copyPt.installments}>
          {(id) => (
            <CountField
              {...counting}
              count={count}
              id={id}
              disabled={state.fix?.chargeable === false}
              onCount={recount}
            />
          )}
        </Field>
        <Field label={state.fix ? copyPt.nextDueDate : copyPt.value1StDueDate}>
          {(id) => (
            <DateBox
              id={id}
              onCommit={(iso) => {
                if (iso) setState((now) => replan(now, { first: iso, count }));
              }}
              disabled={state.fix !== null && !firstOpen(state)}
              value={state.fix ? firstOpen(state) : firstOf(state)}
            />
          )}
        </Field>
      </div>
      {isWrongCount(typing) ? (
        <p className={`${styles.quiet} ${styles.wrongCount}`} data-wrong role="alert">
          {formatMessage(
            isWhole(typing ?? "")
              ? copyPt.ledgerAtMostInstallments
              : copyPt.ledgerWholeInstallments,
            MAX_COUNT,
          )}
        </p>
      ) : null}
      <EvenedNote back={evening.back} />
    </div>
  );
}

const isWrongCount = (typing: string | null): boolean =>
  Boolean(typing) && (!isWhole(typing ?? "") || Number(typing) > MAX_COUNT);

function CountField({
  id,
  count,
  onCount,
  disabled,
  typing,
  setTyping,
}: Count & {
  id: string;
  count: number;
  onCount: (count: number) => void;
  disabled: boolean;
}): ReactElement {
  const wrong = isWrongCount(typing);
  const recount = (text: string): void => {
    const next = countText(text);
    setTyping(() => next);
    if (next !== "" && !isWrongCount(next)) onCount(Number(next));
  };
  return (
    <Few>
      <Input
        disabled={disabled}
        id={id}
        inputMode="numeric"
        // A wrong count stays written, with the reason beside it, and is not saved.
        data-unsettled={wrong || undefined}
        invalid={wrong}
        onBlur={() => setTyping((now) => (wrong ? now : null))}
        onChange={(event) => recount(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        size="sm"
        value={typing ?? String(count)}
      />
    </Few>
  );
}

/** A full scholarship, or a contract that still has nothing to charge. */
function NoInstallments({ state, setState, free }: Part & { free: boolean }): ReactElement {
  const none = state.chargedUntil
    ? formatMessage(copyPt.ledgerChargedUntil, date(state.chargedUntil))
    : copyPt.ledgerNoInstallments;
  return (
    <>
      <p className={styles.quiet}>
        {free ? copyPt.ledgerFullScholarshipSheet : none}{" "}
        <button
          className={styles.again}
          onClick={() =>
            setState((now) =>
              free ? replan(now, { first: firstOf(now), count: YEAR }) : asFree(now),
            )
          }
          type="button"
        >
          {free ? copyPt.ledgerChargeTuition : copyPt.ledgerIsFullScholarship}
        </button>
      </p>
      {free ? <WhyFree setState={setState} state={state} /> : null}
    </>
  );
}

export function TermFields({
  state,
  setState,
  awaitingTerms,
  over,
}: Part & Pick<School, "awaitingTerms"> & { over: TooMuch | null }): ReactElement {
  const each = useId();
  // A scholarship never adds to the discount for paying on time.
  const names =
    state.fix && state.scholarship
      ? TERM_NAMES.filter((name) => name !== "punctuality")
      : TERM_NAMES;
  return (
    <>
      <div>
        <Unfolding on={state.byTotal}>
          <p className={styles.quiet} id={each}>
            {copyPt.sheetEachInstallment}
          </p>
        </Unfolding>
        <div
          {...(state.byTotal && { role: "group", "aria-labelledby": each })}
          className={styles.terms}
        >
          {names.map((name) => (
            <Field key={name} label={TERM_LABEL[name]}>
              {(id) => (
                <Money
                  id={id}
                  invalid={over?.term === name}
                  of={state.byTotal ? null : state.monthly}
                  onChange={(cents) =>
                    setState((now) => withTerms(now, { ...now.terms, [name]: cents }))
                  }
                  placeholder={awaitingTerms ? "" : copyPt.ledgerNotAgreed}
                  value={state.terms[name]}
                />
              )}
            </Field>
          ))}
        </div>
      </div>
      {over ? (
        <p className={styles.quiet} data-wrong role="alert">
          {tooMuchWords(over)}
        </p>
      ) : null}
    </>
  );
}

/** The classes and the charges it already has, which this contract does not touch. */
function OnRecord({ state: { id, classes } }: Pick<Part, "state">): ReactElement {
  const ledger = useLedger();
  const { charges } = ledger;
  const had = charges.filter((row) => row.enrollmentId === id && !row.canceled);
  return (
    <div>
      <p className={styles.quiet}>
        {classes.length > 0
          ? classes
              .map((stay) => `${stay.name}, ${formatMessage(copyPt.formatSince3, date(stay.from))}`)
              .join(" · ")
          : copyPt.noClass}
      </p>
      {had.length > 0 ? (
        <p className={styles.quiet}>
          {formatMessage(
            copyPt.ledgerAlreadyIn,
            had.map((row) => `${chargeLabel(row, ledger)}, ${money(row.cents)}`).join("; "),
          )}
        </p>
      ) : null}
    </div>
  );
}

/** Only tells: the contract is saved with what is written, and the rest stays not agreed. */
function NoSchoolTerms(): ReactElement {
  const { role } = useStaffAccess();
  return (
    <p className={styles.quiet} role="status">
      {copyPt.ledgerNoSchoolTerms}{" "}
      {role && settingsSectionsFor(role).includes("financeiro") ? (
        <Link className={styles.again} href="/ajustes?secao=financeiro" target="_blank">
          {copyPt.ledgerSetSchoolTerms}
        </Link>
      ) : null}
    </p>
  );
}

const ABOUT: [RegExp, "class" | "contract" | "period"][] = [
  [/turma|estágio/iu, "class"],
  [/mensalidade|contrato|bolsa|desconto|quem paga/iu, "contract"],
  [/início|fim|data|começar/iu, "period"],
];
/** What the server refused, beside the part it speaks of; the footer has the alert. */
function Refusal({ at }: { at: "class" | "contract" | "period" }): ReactElement | null {
  const { failure } = useStore();
  if (!failure || typeof failure === "string") return null;
  const about = ABOUT.find(([words]) => words.test(failure.text))?.[1];
  return about === at ? (
    <p className={styles.quiet} data-wrong>
      {failure.text}
    </p>
  ) : null;
}

const FULL = 100;
/** A scholarship goes on with the renewal, and its amount follows the one that is charged. */
function Scholarship({ state, setState }: Part): ReactElement | null {
  const { scholarship } = state;
  if (!scholarship || scholarship.pct >= FULL || isFree(state)) return null;
  const whole = fullMonthly(state.monthly, scholarship.pct);
  return (
    <p className={styles.quiet}>
      {whole
        ? formatMessage(copyPt.ledgerScholarshipGoesOn, scholarship.pct, money(whole))
        : formatMessage(copyPt.formatScholarship, scholarship.pct)}{" "}
      <button
        className={styles.again}
        onClick={() => setState((now) => ({ ...now, scholarship: null }))}
        type="button"
      >
        {copyPt.ledgerNoScholarship}
      </button>
    </p>
  );
}
function WhyFree({ state, setState }: Part): ReactElement {
  return (
    <Field label={copyPt.reasonForTheScholarship} wide>
      {(id) => (
        <Input
          id={id}
          onChange={(event) => {
            const agreement = event.target.value;
            setState((now) => ({ ...now, scholarship: { pct: FULL, agreement } }));
          }}
          placeholder={copyPt.optional}
          size="sm"
          value={state.scholarship?.agreement ?? ""}
        />
      )}
    </Field>
  );
}

/** Only a renewal asks these: what happens to the current contract, and whether there is a risk. */
export function Continuity({
  state,
  setState,
  target,
}: Part & { target: SheetTarget }): ReactElement | null {
  const { today } = useStore();
  const ledger = useLedger();
  const { late, lateCount } = ledgerSummary(ledger, today);
  const ended = ledger.enrollments.find(({ id }) => id === target.enrollmentId)?.endedOn;
  const ending = endingToday(ledger, { state, target });
  if (ended && late === 0) return null;
  return (
    <Group layout="beside" title={copyPt.currentEnrollment}>
      {ended ? null : (
        <Choice
          hidden
          label={copyPt.currentEnrollment}
          onChange={(previous) => setState((now) => ({ ...now, previous }))}
          options={[
            { id: "keep", label: copyPt.ledgerGoesToEnd },
            { id: "end", label: copyPt.ledgerEndsToday },
          ]}
          value={state.previous}
        />
      )}
      {ending ? (
        <p className={styles.quiet}>
          {[
            ending.gone.length > 0
              ? plural(ending.gone.length, [
                  copyPt.ledgerEndingDropsOne,
                  copyPt.ledgerEndingDropsMany,
                  money(ending.goneCents),
                ])
              : copyPt.ledgerEndingDropsNone,
            ...(ending.owes > 0
              ? [formatMessage(copyPt.ledgerEndingOwes, money(ending.owes))]
              : []),
          ].join(" ")}
        </p>
      ) : null}
      {late > 0 ? (
        <label className={styles.risk}>
          <Switch
            checked={state.risk}
            onCheckedChange={(risk) => setState((now) => ({ ...now, risk }))}
          />
          <span>
            {plural(lateCount, [copyPt.ledgerFlagRiskOne, copyPt.ledgerFlagRiskMany, money(late)])}
          </span>
        </label>
      ) : null}
    </Group>
  );
}
