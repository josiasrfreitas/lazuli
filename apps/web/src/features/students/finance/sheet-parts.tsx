"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Input, Switch } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  TERM_NAMES,
  ledgerSummary,
  type Charge,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { BookPick } from "./book-pick";
import { useBooks, type BookChoice } from "./books";
import { useGoing } from "./going";
import { Choice, DateBox, Field, Money } from "./inputs";
import { PayerPick } from "./payer-pick";
import { Classes, NextClass } from "./sheet-class";
import {
  MAX_COUNT,
  addedExtra,
  enrollmentFrom,
  firstOf,
  patched,
  removed,
  replan,
  tuitionIn,
  withAgreement,
  withAmount,
  withBook,
  type SheetState,
} from "./sheet-state";
import { useLedger, useStore, type SheetMode } from "./store";
import { TERM_LABEL, plural } from "./texts";
import styles from "./sheet.module.css";

export type Part = {
  state: SheetState;
  setState: (change: (now: SheetState) => SheetState) => void;
};

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className={styles.group}>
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
      <Group title={copyPt.ledgerPeriod}>
        <div className={styles.four}>
          <Field label={copyPt.ledgerStartsOn}>
            {(id) => (
              <DateBox
                id={id}
                near={first}
                onCommit={(iso) => setState((now) => ({ ...now, start: iso }))}
                value={enrollment.start}
              />
            )}
          </Field>
          <Field label={copyPt.ledgerEndsOn}>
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
        <Classes setState={setState} start={enrollment.start} state={state} />
      )}
      <section className={styles.extra}>
        <label>
          <Switch
            checked={state.agreed}
            onCheckedChange={(next) => setState((now) => withAgreement(now, next, fixing))}
          />
          <span>{copyPt.ledgerContract}</span>
          {state.agreed ? null : (
            <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>
          )}
        </label>
        {state.agreed ? (
          <div className={styles.agreement} data-enter>
            <div className={styles.three}>
              <Field label={copyPt.ledgerTuition}>
                {() => (
                  <Money
                    id="mensalidade"
                    onChange={(cents) => setState((now) => withAmount(now, cents, fixing))}
                    placeholder={count === 0 ? copyPt.ledgerFullScholarship : money(0)}
                    value={state.monthly || null}
                  />
                )}
              </Field>
              <Field label={copyPt.ledgerInstallments}>
                {(id) => (
                  <Input
                    id={id}
                    inputMode="numeric"
                    onBlur={() => setTyping(null)}
                    onChange={(event) => recount(event.target.value)}
                    onFocus={(event) => event.currentTarget.select()}
                    size="sm"
                    value={typing ?? String(count)}
                  />
                )}
              </Field>
              <Field label={copyPt.ledgerFirstDue}>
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
              <div className={styles.four}>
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
      <div className={styles.extras}>
        <Extra
          kind="ENROLLMENT_FEE"
          setState={setState}
          state={state}
          title={copyPt.ledgerEnrollmentFee}
        />
        <BookExtra
          contractId={contractId}
          renewing={mode === "renew"}
          setState={setState}
          state={state}
        />
      </div>
    </>
  );
}

/** Enrollment fee and book: in or out, one press. They are lines of the same list. */
function Extra({
  kind,
  title,
  state,
  setState,
  onAdd,
  children,
}: Part & {
  kind: LedgerKind;
  title: string;
  onAdd?: () => void;
  /** What the line is, below its amount and its date. */
  children?: (row: Charge) => ReactNode;
}): ReactElement {
  const rows = state.rows.filter((row) => row.kind === kind && !row.canceled);
  const on = rows.length > 0;
  return (
    <section className={styles.extra} data-on={on || undefined}>
      <label>
        <Switch
          checked={on}
          onCheckedChange={(next) => {
            if (next && onAdd) onAdd();
            else
              setState((now) =>
                next
                  ? addedExtra(now, kind)
                  : rows.reduce((all, row) => removed(all, row.id, true), now),
              );
          }}
        />
        <span>{title}</span>
      </label>
      {rows.map((row) => (
        <div className={styles.line} data-enter key={row.id}>
          {children?.(row)}
          <div className={children ? styles.four : styles.three}>
            <Money
              label={formatMessage(copyPt.ledgerAmountOf, title)}
              onChange={(cents) => setState((now) => patched(now, row.id, { cents: cents ?? 0 }))}
              value={row.cents || null}
            />
            <DateBox
              label={formatMessage(copyPt.ledgerDueOf, title)}
              onCommit={(iso) => setState((now) => patched(now, row.id, { due: iso }))}
              value={row.due}
            />
            {children ? null : (
              <Input
                aria-label={copyPt.ledgerDescription}
                onChange={(event) =>
                  setState((now) => patched(now, row.id, { description: event.target.value }))
                }
                placeholder={copyPt.ledgerDescription}
                size="sm"
                value={row.description}
              />
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

/** The book comes from the catalog with its price; turning it on brings the one needed next. */
function BookExtra({
  state,
  setState,
  contractId,
  renewing,
}: Part & { contractId: string | null; renewing: boolean }): ReactElement {
  const books = useBooks(true);
  const { stageId } = useGoing(state, renewing);
  const choose = (now: SheetState, id: string, choice: BookChoice): SheetState =>
    withBook(now, {
      id,
      choice,
      price: choice.stageId ? books.priceOf(choice.stageId, contractId) : null,
    });
  const next = renewing ? stageId : books.suggested;
  const wanted = next && !books.owns(next) ? next : null;
  return (
    <Extra
      kind="MATERIAL"
      onAdd={() =>
        setState((now) => {
          const added = addedExtra(now, "MATERIAL");
          const id = added.rows.at(-1)?.id;
          const name = wanted && books.nameOf(wanted);
          return id && name ? choose(added, id, { stageId: wanted, name }) : added;
        })
      }
      setState={setState}
      state={state}
      title={copyPt.ledgerBook}
    >
      {(row) => (
        <BookPick
          bare
          books={books}
          onChange={(choice) => setState((now) => choose(now, row.id, choice))}
          value={{ stageId: state.books[row.id] ?? null, name: row.description }}
        />
      )}
    </Extra>
  );
}

/** Only a renewal asks these: what happens to the current contract, and whether there is a risk. */
export function Continuity({ state, setState }: Part): ReactElement {
  const { today } = useStore();
  const { late, lateCount } = ledgerSummary(useLedger(), today);
  return (
    <Group title={copyPt.ledgerCurrentEnrollment}>
      <Choice
        hidden
        label={copyPt.ledgerCurrentEnrollment}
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
