"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Input } from "@lazuli/ui";
import {
  TERM_NAMES,
  accountOf,
  enrollmentOf,
  expectedOn,
  owedToday,
  paidAfterTime,
  termOf,
  type Charge,
  type DateReading,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
  type TermName,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { agreementOf } from "./edit-deed";
import { Choice, Field, Money, Pick } from "./inputs";
import { useLedger } from "./store";
import type { UnfitCharge } from "./terms-fit";
import { KIND_LABEL, TERM_LABEL, enrollmentName, enrollmentTitle, unfitWords } from "./texts";
import styles from "./panel.module.css";

export type Fields = {
  cents: number | null;
  due: string;
  kind: LedgerKind;
  description: string;
  enrollmentId: string;
  own: Charge["own"];
};
type Set = (patch: Partial<Fields>) => void;

export const WHY_LABEL: Record<DateReading, string> = {
  more: copyPt.ledgerGaveTime,
  wrong: copyPt.ledgerDateWasWrong,
};
/** What is still owed today of these charges, as their rows in the list say it. */
export const owedOf = (
  ledger: LedgerFacts,
  { rows, today }: { rows: readonly Charge[]; today: string },
): number => rows.reduce((cents, row) => cents + owedToday(accountOf(ledger, row), today), 0);
/** The money of each reading, summed over the charges that could mean either. */
export function whyFacts(
  { before, more, wrong }: Record<"before" | DateReading, LedgerFacts>,
  { asked, today }: { asked: readonly Charge[]; today: string },
): { owed: Record<DateReading, number>; interest: number; count: number } {
  const ids = new Set(asked.map(({ id }) => id));
  const sum = (ledger: LedgerFacts, field: "total" | "interest"): number =>
    ledger.charges
      .filter(({ id }) => ids.has(id))
      .reduce((cents, row) => cents + expectedOn(accountOf(ledger, row), today)[field], 0);
  return {
    count: asked.length,
    owed: { more: sum(more, "total"), wrong: sum(wrong, "total") },
    interest: sum(before, "interest"),
  };
}
/** Two readings of the same date, each with what is owed today if it is the true one. */
export function WhyChanged({
  value,
  owed,
  interest,
  count,
  onChange,
}: {
  value: DateReading;
  owed: Record<DateReading, number>;
  /** What more time keeps. */
  interest: number;
  /** Overdue charges that the amounts add up. */
  count: number;
  onChange: (why: DateReading) => void;
}): ReactElement {
  const kept =
    interest > 0
      ? formatMessage(copyPt.ledgerInterestStays, money(interest))
      : copyPt.ledgerNoInterestYet;
  return (
    <div aria-label={copyPt.ledgerWhyChanged} className={styles.enter} role="group">
      <strong className={styles.ask}>{copyPt.ledgerWhyChanged}</strong>
      <div className={styles.amounts}>
        {(["more", "wrong"] as const).map((id) => (
          <button aria-pressed={value === id} key={id} onClick={() => onChange(id)} type="button">
            <span>{WHY_LABEL[id]}</span>
            <strong>{formatMessage(copyPt.ledgerOwesToday, money(owed[id]))}</strong>
          </button>
        ))}
      </div>
      <p aria-live="polite" className={styles.quiet}>
        {value === "more" ? kept : copyPt.ledgerFeesRedone}
        {count > 1 ? ` ${formatMessage(copyPt.ledgerSumOfLate, count)}` : null}
      </p>
    </div>
  );
}

/** The agreement in force, said before anyone tries to change the date again. */
export function Agreement({
  charge,
  onUndo,
}: {
  charge: Charge;
  onUndo: () => void;
}): ReactElement | null {
  const ledger = useLedger();
  const { extended } = charge;
  if (!extended) return null;
  const words = extended.owed > 0 ? copyPt.ledgerAgreementOwing : copyPt.ledgerAgreementFree;
  let rest: ReactElement = (
    <button className={styles.link} onClick={onUndo} type="button">
      {copyPt.ledgerUndoAgreement}
    </button>
  );
  if (paidAfterTime(ledger, charge)) rest = <p>{copyPt.ledgerAgreementPaid}</p>;
  else if (!agreementOf(ledger, charge)) rest = <p>{copyPt.ledgerAgreementKept}</p>;
  return (
    <div className={styles.account}>
      <p>{formatMessage(words, date(extended.on), date(charge.due), money(extended.owed))}</p>
      {rest}
    </div>
  );
}

/** Only a fee or a loose charge outside a contract can be told apart or moved. */
function freedom(
  charge: Charge,
  { enrollments }: Pick<LedgerFacts, "enrollments">,
): { kind: boolean; enrollment: boolean } {
  const small = charge.kind === "ENROLLMENT_FEE" || charge.kind === "OTHER";
  const contract = enrollments.find(({ id }) => id === charge.enrollmentId)?.contractId;
  return { enrollment: small, kind: small && !contract && charge.receipts.length === 0 };
}
const KINDS = (["ENROLLMENT_FEE", "OTHER"] as const).map((id) => ({ id, label: KIND_LABEL[id] }));

/** The subtitle already says what the charge is: this is there only when it can be another thing. */
export function Identity({
  charge,
  fields,
  set,
}: {
  charge: Charge;
  fields: Fields;
  set: Set;
}): ReactElement | null {
  const ledger = useLedger();
  const { enrollments } = ledger;
  const [open, setOpen] = useState(false);
  const free = freedom(charge, ledger);
  if (!free.kind && !free.enrollment) return null;
  if (!open)
    return (
      <button className={styles.link} onClick={() => setOpen(true)} type="button">
        {free.kind ? copyPt.ledgerChangeIdentity : copyPt.ledgerChangeItsEnrollment}
      </button>
    );
  return (
    <div className={styles.enter}>
      {free.kind ? (
        <Choice
          hidden
          label={copyPt.type}
          onChange={(kind) => set({ kind })}
          options={KINDS}
          value={fields.kind === "OTHER" ? "OTHER" : "ENROLLMENT_FEE"}
        />
      ) : null}
      {free.enrollment ? (
        <div className={styles.short}>
          <Field label={copyPt.enrollment}>
            {(id) => (
              <Pick
                id={id}
                onChange={(enrollmentId) => set({ enrollmentId })}
                options={[
                  { id: "", label: copyPt.ledgerNoEnrollment },
                  ...enrollments.map((item) => ({
                    id: item.id,
                    label: enrollmentName(item, ledger),
                  })),
                ]}
                value={fields.enrollmentId}
              />
            )}
          </Field>
        </div>
      ) : null}
    </div>
  );
}

/** What the charge is and, under it, its date; while that changes, it is the original one. */
export function Subtitle({ charge, fields }: { charge: Charge; fields: Fields }): ReactElement {
  const ledger = useLedger();
  const { enrollments } = ledger;
  const enrollment = enrollments.find(({ id }) => id === fields.enrollmentId);
  const changed = fields.due !== charge.due;
  return (
    <>
      {[
        KIND_LABEL[fields.kind],
        enrollment ? enrollmentTitle(enrollment, ledger) : copyPt.ledgerNoEnrollment,
      ].join(" · ")}
      <br />
      {formatMessage(changed ? copyPt.ledgerDueWas : copyPt.ledgerDueOf, date(charge.due))}
    </>
  );
}

function wordsLabel(kind: LedgerKind, isName: boolean): { label: string; hint?: string } {
  if (isName) return { label: copyPt.name };
  const hint = kind === "ENROLLMENT_FEE" ? copyPt.ledgerFeeNoteWhere : copyPt.ledgerNoteWhere;
  return { label: copyPt.note, hint };
}

/** The book of a contract already came with its name. */
const asksName = (kind: Fields["kind"], contract: string | null | undefined): boolean =>
  kind === "OTHER" || (kind === "MATERIAL" && !contract);

/**
 * The words of a charge. For a loose one or a book they are its name; for tuition and fee, which
 * already have one, a note. The one of a single fee is also the name of its order, which other lists read.
 */
export function Words({
  charge,
  fields,
  set,
}: {
  charge: Charge;
  fields: Fields;
  set: Set;
}): ReactElement {
  const ledger = useLedger();
  const { enrollments } = ledger;
  const [open, setOpen] = useState(false);
  const { kind, description } = fields;
  const contract = enrollmentOf(charge, enrollments)?.contractId;
  const isName = kind === "OTHER" || kind === "MATERIAL";
  if (open || asksName(kind, contract))
    return (
      <Field {...wordsLabel(kind, isName)}>
        {(id) => (
          <Input
            autoFocus={open}
            id={id}
            onChange={(event) => set({ description: event.target.value })}
            size="sm"
            value={description}
          />
        )}
      </Field>
    );
  if (!description)
    return (
      <button className={styles.link} onClick={() => setOpen(true)} type="button">
        {isName ? copyPt.ledgerGiveName : copyPt.ledgerAddNoteLine}
      </button>
    );
  return (
    <Summary
      action={isName ? copyPt.ledgerChangeName : copyPt.edit}
      onOpen={() => setOpen(true)}
      text={isName ? description : formatMessage(copyPt.ledgerNoteIs, description)}
    />
  );
}

function Summary({
  text,
  action,
  onOpen,
}: {
  text: string;
  /** Null when there is nothing to change. */
  action: string | null;
  onOpen: () => void;
}): ReactElement {
  return (
    <div className={styles.line}>
      <span>{text}</span>
      {action ? (
        <button className={styles.link} onClick={onOpen} type="button">
          {action}
        </button>
      ) : null}
    </div>
  );
}

/** With none agreed for the enrollment, a discount here is of this charge and of no other. */
const labelOf = (name: TermName, enrollment: LedgerEnrollment | undefined): string =>
  name === "discount" && !enrollment?.rules.some(({ terms }) => terms.discount)
    ? copyPt.ledgerOneOffDiscount
    : TERM_LABEL[name];

/** Late fee, interest and discounts of this charge alone; empty follows the enrollment. */
export function OwnTerms({
  charge,
  enrollment,
  base,
  unfit,
  onChange,
  children,
}: {
  charge: Charge;
  enrollment: LedgerEnrollment | undefined;
  base: number | null;
  /** The one that does not fit in the amount, always in sight. */
  unfit: UnfitCharge | null;
  onChange: (own: Charge["own"]) => void;
  /** What the discount asks, right under it: it is the last of the terms. */
  children?: ReactNode;
}): ReactElement {
  const has = Object.values(charge.own).some((value) => value !== undefined);
  const [open, setOpen] = useState(has);
  const values = TERM_NAMES.map((name) => ({ name, value: termOf({ charge, enrollment }, name) }));
  const active = values.some(({ value }) => (value ?? 0) > 0);
  const set = (name: TermName, cents: number | null): void => {
    const rest = Object.entries(charge.own).filter(([key]) => key !== name);
    onChange(Object.fromEntries(cents === null ? rest : [...rest, [name, cents]]));
  };
  // It stays open while the amount is typed again.
  if (unfit && !open) setOpen(true);
  if (!open && !unfit)
    return (
      <Summary
        action={copyPt.ledgerChangeTermsHere}
        onOpen={() => setOpen(true)}
        text={
          enrollment && charge.kind === "TUITION"
            ? copyPt.ledgerTermsOfEnrollment
            : copyPt.ledgerNoTerms
        }
      />
    );
  return (
    <section className={styles.section}>
      <h3>{copyPt.ledgerOwnTerms}</h3>
      <div className={styles.grid}>
        {values.map(({ name, value }) => (
          <Field key={name} label={labelOf(name, enrollment)}>
            {(id) => (
              <Money
                id={id}
                invalid={unfit?.term === name}
                of={base}
                onChange={(cents) => set(name, cents)}
                placeholder={copyPt.ledgerNotAgreed}
                value={value}
              />
            )}
          </Field>
        ))}
      </div>
      {unfit ? (
        <p className={styles.wrong} role="alert">
          {unfitWords(unfit)}
        </p>
      ) : null}
      {children}
      {active ? (
        <button
          className={styles.link}
          onClick={() => onChange({ lateFee: 0, interest: 0, punctuality: 0, discount: 0 })}
          type="button"
        >
          {copyPt.ledgerZeroAll}
        </button>
      ) : (
        <p className={styles.quiet}>{copyPt.ledgerBareAmount}</p>
      )}
    </section>
  );
}
