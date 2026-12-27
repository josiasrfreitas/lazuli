"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Input, Switch } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { TERM_NAMES, ledgerSummary } from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { Few, Choice, DateBox, Field, Money } from "./inputs";
import { PayerPick } from "./payer-pick";
import { Classes, NextClass } from "./sheet-class";
import {
  MAX_COUNT,
  enrollmentFrom,
  firstOf,
  replan,
  tuitionIn,
  withAgreement,
  withAmount,
  type SheetState,
} from "./sheet-state";
import { useLedger, useStore, type SheetMode } from "./store";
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
}: Part & {
  mode: SheetMode;
  contractId: string | null;
  /** The school's terms are on their way, so an empty field does not say "none" yet. */
  awaitingTerms: boolean;
}): ReactElement {
  const fixing = mode === "fix";
  const { payer } = useLedger().details;
  const count = tuitionIn(state.rows).length;
  const [typing, setTyping] = useState<string | null>(null);
  const first = firstOf(state);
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
      {mode === "renew" ? (
        <NextClass period={enrollment} setState={setState} state={state} />
      ) : (
        <Classes period={enrollment} setState={setState} state={state} />
      )}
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
              <Field id="mensalidade" label={copyPt.tuitionPayment}>
                {(id) => (
                  <Money
                    id={id}
                    onChange={(cents) => setState((now) => withAmount(now, cents, fixing))}
                    placeholder={count === 0 ? copyPt.fullScholarship : money(0)}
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
              <p className={styles.quiet}>{copyPt.ledgerFullScholarshipSheet}</p>
            ) : (
              <div className={styles.terms}>
                {TERM_NAMES.map((name) => (
                  <Field key={name} label={TERM_LABEL[name]}>
                    {(id) => (
                      <Money
                        id={id}
                        of={state.monthly}
                        onChange={(cents) =>
                          setState((now) => ({ ...now, terms: { ...now.terms, [name]: cents } }))
                        }
                        placeholder={awaitingTerms ? "" : copyPt.ledgerNotAgreed}
                        value={state.terms[name]}
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}
            {none && count > 0 && !awaitingTerms ? (
              <p className={styles.quiet}>{copyPt.ledgerNothingCounted}</p>
            ) : null}
            {payer || contractId ? null : (
              <PayerPick
                onChange={(next) => setState((now) => ({ ...now, payer: next }))}
                value={state.payer}
              />
            )}
          </div>
        ) : null}
      </section>
    </>
  );
}

/** Only a renewal asks these: what happens to the current contract, and whether there is a risk. */
export function Continuity({ state, setState }: Part): ReactElement {
  const { today } = useStore();
  const { late, lateCount } = ledgerSummary(useLedger(), today);
  return (
    <Group layout="beside" title={copyPt.currentEnrollment}>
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
