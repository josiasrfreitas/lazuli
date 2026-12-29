"use client";
import { useState, type ReactElement } from "react";
import { Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Few, Field } from "./inputs";
import { wholeOf, withScholarship } from "./sheet-fix";
import { MainFields, TermFields, type Part } from "./sheet-parts";
import { WHOLE, discountOver, enrollmentFrom, isFree, tuitionIn } from "./sheet-state";
import styles from "./sheet.module.css";

/** What the contract says, in the order the sheet that creates one asks it. */
export function ContractConditions({ state, setState }: Part): ReactElement {
  const [typing, setTyping] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const free = isFree(state);
  const charged = !free && (tuitionIn(state.rows).length > 0 || state.monthly !== null);
  return (
    <>
      <Period setState={setState} state={state} />
      <section className={styles.extra}>
        <div
          className={styles.agreement}
          onBlur={() => setWriting(false)}
          onInput={() => setWriting(true)}
        >
          <MainFields {...{ free, setState, setTyping, state, typing }} />
          {charged ? (
            <TermFields
              awaitingTerms={false}
              over={writing ? null : discountOver(state)}
              setState={setState}
              state={state}
            />
          ) : null}
          <Scholarship
            key={String(state.scholarship?.pct ?? "none")}
            setState={setState}
            state={state}
          />
        </div>
      </section>
    </>
  );
}

/** The start is of the enrollment and its class; the contract only changes where it ends. */
function Period({ state, setState }: Part): ReactElement {
  const { start, end } = enrollmentFrom(state);
  return (
    <div className={styles.four}>
      <Field label={copyPt.home}>
        {(id) => <Input disabled id={id} readOnly size="sm" value={date(start)} />}
      </Field>
      <Field label={copyPt.end}>
        {(id) => (
          <DateBox
            id={id}
            near={end}
            onCommit={(iso) => setState((now) => ({ ...now, end: iso }))}
            value={end}
          />
        )}
      </Field>
    </div>
  );
}

/** "12,5" as a number up to 100; null when it is not one. */
export function readPct(text: string): number | null {
  const clean = text.trim().replace("%", "").replace(".", ",");
  if (clean === "") return 0;
  if (!/^\d{1,3}(?:,\d{1,4})?$/u.test(clean)) return null;
  const pct = Number(clean.replace(",", "."));
  return pct <= WHOLE ? pct : null;
}
const shown = (pct: number): string => (pct === 0 ? "" : String(pct).replace(".", ","));

/** Written whole before it counts: on the way to 50 there is a 5, which is another scholarship. */
function Percentage({ state, setState, asked }: Part & { asked: boolean }): ReactElement {
  const pct = state.scholarship?.pct ?? 0;
  const [text, setText] = useState(shown(pct));
  const typed = readPct(text);
  const commit = (): void => {
    if (typed !== null && typed !== pct) setState((now) => withScholarship(now, typed));
  };
  return (
    <Field label={copyPt.contractSheetScholarshipPct}>
      {(id) => (
        <Few>
          <Input
            autoComplete="off"
            autoFocus={asked}
            data-unsettled={typed === null || undefined}
            id={id}
            inputMode="decimal"
            invalid={typed === null}
            onBlur={commit}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || typed === pct) return;
              event.preventDefault();
              commit();
            }}
            size="sm"
            value={text}
          />
        </Few>
      )}
    </Field>
  );
}

/** What the scholarship is over, and the way out of it. */
function Granted({ state, setState }: Part): ReactElement {
  const whole = wholeOf(state);
  const isAll = state.scholarship?.pct === WHOLE;
  return (
    <p className={styles.quiet}>
      {isAll
        ? copyPt.ledgerFullScholarshipSheet
        : whole && formatMessage(copyPt.contractSheetWhole, money(whole))}{" "}
      <button
        className={styles.again}
        onClick={() => setState((now) => withScholarship(now, 0))}
        type="button"
      >
        {copyPt.ledgerNoScholarship}
      </button>
    </p>
  );
}

function Scholarship({ state, setState }: Part): ReactElement | null {
  const pct = state.scholarship?.pct ?? 0;
  const [asking, setAsking] = useState(false);
  if (state.byTotal) return pct > 0 ? <p className={styles.quiet}>{given(pct)}</p> : null;
  if (pct === 0 && !asking)
    return state.monthly ? (
      <p>
        <button className={styles.again} onClick={() => setAsking(true)} type="button">
          {copyPt.contractSheetGiveScholarship}
        </button>
      </p>
    ) : null;
  return (
    <>
      <div className={styles.grant}>
        <Percentage asked={asking} setState={setState} state={state} />
        {pct > 0 ? <Why setState={setState} state={state} /> : null}
      </div>
      {pct > 0 ? <Granted setState={setState} state={state} /> : null}
    </>
  );
}
const given = (pct: number): string => formatMessage(copyPt.formatScholarship, shown(pct));

function Why({ state, setState }: Part): ReactElement {
  return (
    <Field label={copyPt.reasonForTheScholarship}>
      {(id) => (
        <Input
          id={id}
          onChange={(event) => {
            const agreement = event.target.value;
            setState((now) => ({
              ...now,
              scholarship: now.scholarship && { ...now.scholarship, agreement },
            }));
          }}
          placeholder={copyPt.optional}
          size="sm"
          value={state.scholarship?.agreement ?? ""}
        />
      )}
    </Field>
  );
}
