"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { Input, Switch } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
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
  enrollmentFrom,
  firstOf,
  isFree,
  replan,
  tuitionIn,
  withAgreement,
  withAmount,
  withTerms,
  type SheetState,
} from "./sheet-state";
import { chargesSomeone, endingToday, fullMonthly } from "./sheet-save";
import { useLedger, useStore, type SheetMode, type SheetTarget } from "./store";
import { TERM_LABEL, plural } from "./texts";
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

export function Conditions({
  state,
  setState,
  mode,
  contractId,
  awaitingTerms,
  unset,
}: Part & {
  mode: SheetMode;
  contractId: string | null;
  /** The school's terms are on their way, so an empty field does not say "none" yet. */
  awaitingTerms: boolean;
  /** The school has no terms of its own to offer. */
  unset: boolean;
}): ReactElement {
  const fixing = mode === "fix";
  const { payer } = useLedger().details;
  const count = tuitionIn(state.rows).length;
  const [typing, setTyping] = useState<string | null>(null);
  const first = firstOf(state);
  const free = !fixing && isFree(state);
  const enrollment = enrollmentFrom(state, undefined);
  const none = TERM_NAMES.every((name) => !state.terms[name]);
  const recount = (text: string): void => {
    const digits = text.replaceAll(/\D/gu, "").slice(0, 2);
    setTyping(digits);
    if (digits !== "")
      setState((now) =>
        replan(now, { first: firstOf(now), count: Math.min(MAX_COUNT, Number(digits)) }, fixing),
      );
  };
  return (
    <>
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
      </Group>
      <Refusal at="period" />
      {mode === "renew" ? (
        <NextClass period={enrollment} setState={setState} state={state} />
      ) : (
        <Classes period={enrollment} setState={setState} state={state} />
      )}
      <Refusal at="class" />
      <section className={styles.extra}>
        <label>
          <Switch
            checked={state.agreed}
            onCheckedChange={(next) => setState((now) => withAgreement(now, next, fixing))}
          />
          <span>{copyPt.contract}</span>
          {state.agreed ? null : (
            <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>
          )}
        </label>
        {state.agreed ? (
          <div className={styles.agreement} data-enter>
            <div className={styles.three}>
              <Field
                id="mensalidade"
                label={free ? copyPt.ledgerWholeMonthly : copyPt.tuitionPayment}
              >
                {(id) => (
                  <Money
                    id={id}
                    onChange={(cents) => setState((now) => withAmount(now, cents, fixing))}
                    placeholder={money(0)}
                    value={state.monthly || null}
                  />
                )}
              </Field>
              <Field label={copyPt.installments}>
                {(id) => (
                  <Few>
                    <Input
                      id={id}
                      inputMode="numeric"
                      onBlur={() => setTyping(null)}
                      onChange={(event) => recount(event.target.value)}
                      onFocus={(event) => event.currentTarget.select()}
                      size="sm"
                      value={typing ?? String(count)}
                    />
                  </Few>
                )}
              </Field>
              <Field label={copyPt.value1StDueDate}>
                {(id) => (
                  <DateBox
                    id={id}
                    onCommit={(iso) => {
                      if (iso) setState((now) => replan(now, { first: iso, count }, fixing));
                    }}
                    value={first}
                  />
                )}
              </Field>
            </div>
            {count === 0 ? (
              <>
                <p className={styles.quiet}>{copyPt.ledgerFullScholarshipSheet}</p>
                {free ? <WhyFree setState={setState} state={state} /> : null}
              </>
            ) : (
              <div className={styles.terms}>
                {TERM_NAMES.map((name) => (
                  <Field key={name} label={TERM_LABEL[name]}>
                    {(id) => (
                      <Money
                        id={id}
                        of={state.monthly}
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
            )}
            {unset ? <NoSchoolTerms /> : null}
            {none && count > 0 && !awaitingTerms ? (
              <p className={styles.quiet}>{copyPt.ledgerNothingCounted}</p>
            ) : null}
            {fixing ? null : <Scholarship setState={setState} state={state} />}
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
  [/início|fim|data/iu, "period"],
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
              ? plural(
                  ending.gone.length,
                  [copyPt.ledgerEndingDropsOne, copyPt.ledgerEndingDropsMany],
                  money(ending.goneCents),
                )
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
            {plural(lateCount, [copyPt.ledgerFlagRiskOne, copyPt.ledgerFlagRiskMany], money(late))}
          </span>
        </label>
      ) : null}
    </Group>
  );
}
