"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Button, Input, Switch } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  TERM_NAMES,
  addMonths,
  ledgerSummary,
  type ClassStay,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, Money, Pick } from "./inputs";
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
  type SheetState,
} from "./sheet-state";
import { useLedger, useStore } from "./store";
import { TERM_LABEL, plural } from "./texts";
import styles from "./sheet.module.css";

const SEMESTER = 6;

type Part = {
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

export function Conditions({ state, setState, fixing }: Part & { fixing: boolean }): ReactElement {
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
      <Classes setState={setState} start={enrollment.start} state={state} />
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
                        placeholder={copyPt.ledgerNotAgreed}
                        value={state.terms[name]}
                      />
                    )}
                  </Field>
                ))}
              </div>
            )}
            {none && count > 0 ? (
              <p className={styles.quiet}>{copyPt.ledgerNothingCounted}</p>
            ) : null}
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
        <Extra kind="MATERIAL" setState={setState} state={state} title={copyPt.ledgerBook} />
      </div>
    </>
  );
}

/** One enrollment, as many classes as it takes. Each one starts on a day; the money does not move. */
function Classes({ state, setState, start }: Part & { start: string }): ReactElement {
  const { classes: options } = useLedger();
  const set = (classes: ClassStay[]): void => setState((now) => ({ ...now, classes }));
  const stayIn = (index: number, from: string): ClassStay => ({
    id: crypto.randomUUID(),
    classId: options[index]?.id ?? "",
    name: options[index]?.name ?? "",
    from,
    to: null,
  });
  const on = state.classes.length > 0;
  return (
    <section className={styles.extra} data-swap>
      <label>
        <Switch
          checked={on}
          disabled={options.length === 0}
          onCheckedChange={(next) => set(next ? [stayIn(0, start)] : [])}
        />
        <span>{copyPt.ledgerClass}</span>
        {on ? null : <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>}
      </label>
      {on ? (
        <Button
          className={styles.swap}
          onClick={() =>
            set([
              ...state.classes,
              stayIn(1, addMonths(state.classes.at(-1)?.from ?? start, SEMESTER)),
            ])
          }
          size="sm"
          type="button"
          variant="link"
        >
          {copyPt.ledgerSwapMidway}
        </Button>
      ) : null}
      {state.classes.map((stay) => (
        <div className={styles.stay} data-enter key={stay.id}>
          <Pick
            label={copyPt.ledgerClass}
            onChange={(classId) => {
              const name = options.find(({ id }) => id === classId)?.name ?? stay.name;
              set(
                state.classes.map((item) =>
                  item.id === stay.id ? { ...item, classId, name } : item,
                ),
              );
            }}
            options={options.map((item) => ({ id: item.id, label: item.name }))}
            value={stay.classId}
          />
          <DateBox
            label={copyPt.ledgerInClassSince}
            onCommit={(from) =>
              set(
                state.classes.map((item) =>
                  item.id === stay.id ? { ...item, from: from || start } : item,
                ),
              )
            }
            value={stay.from}
          />
        </div>
      ))}
    </section>
  );
}

/** Enrollment fee and book: in or out, one press. They are lines of the same list. */
function Extra({
  kind,
  title,
  state,
  setState,
}: Part & { kind: LedgerKind; title: string }): ReactElement {
  const rows = state.rows.filter((row) => row.kind === kind && !row.canceled);
  const on = rows.length > 0;
  return (
    <section className={styles.extra} data-on={on || undefined}>
      <label>
        <Switch
          checked={on}
          onCheckedChange={(next) =>
            setState((now) =>
              next
                ? addedExtra(now, kind)
                : rows.reduce((all, row) => removed(all, row.id, true), now),
            )
          }
        />
        <span>{title}</span>
      </label>
      {rows.map((row) => (
        <div className={styles.three} data-enter key={row.id}>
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
          <Input
            aria-label={kind === "MATERIAL" ? copyPt.ledgerWhichBook : copyPt.ledgerDescription}
            onChange={(event) =>
              setState((now) => patched(now, row.id, { description: event.target.value }))
            }
            placeholder={kind === "MATERIAL" ? copyPt.ledgerWhichBook : copyPt.ledgerDescription}
            size="sm"
            value={row.description}
          />
        </div>
      ))}
    </section>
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
