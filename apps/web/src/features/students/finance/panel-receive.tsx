"use client";
import { type ReactElement, type ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  expectedOn,
  isPaid,
  isUnusual,
  receivedOf,
  type Charge,
  type Expected,
  type ReceiptReading,
} from "@lazuli/domain/student-ledger";
import type { ReceiptRefusal } from "@lazuli/domain";
import { useReceipt, type Named, type ReceiptForm } from "./use-receipt";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, MethodPick, Money } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { Elsewhere } from "./receive-elsewhere";
import { answerOptions, readingQuestion, readingWords } from "./reading";
import { plausible } from "./read-date";
import { useStore } from "./store";
import { chargeLabel, nameOf, plural } from "./texts";
import styles from "./panel.module.css";

/** The amounts that make sense for that day, so nobody has to do the math. */
function likely({ base, punctual, total }: Expected): Named[] {
  const list: Named[] = [];
  const fees = total > base;
  if (fees) list.push({ id: "fees", label: copyPt.ledgerWithFees, cents: total });
  list.push({
    id: "base",
    label: fees ? copyPt.ledgerWithoutFees : copyPt.ledgerFullAmount,
    cents: base,
  });
  if (punctual > 0)
    list.push({ id: "on-time", label: copyPt.ledgerWithDiscount, cents: base - punctual });
  return list.length > 1 ? list : [];
}

function Split({
  reading,
  expected,
  onFee,
}: {
  reading: ReceiptReading;
  expected: Expected;
  onFee: (cents: number) => void;
}): ReactElement {
  return (
    <div className={styles.grid}>
      <Field label={copyPt.payLateFee}>
        {(id) => (
          <Money
            id={id}
            of={expected.base}
            onChange={(cents) => onFee(cents ?? 0)}
            value={reading.lateFee}
          />
        )}
      </Field>
      <Field
        label={plural(expected.days, [copyPt.ledgerInterestDaysOne, copyPt.ledgerInterestDaysMany])}
      >
        {(id) => (
          <Money
            id={id}
            of={expected.base}
            onChange={(cents) => onFee(Math.max(0, reading.extra - (cents ?? 0)))}
            value={reading.interest}
          />
        )}
      </Field>
    </div>
  );
}

export function ReceivePanel({
  charge: saved,
  tabs,
  editing = false,
  onDone,
}: {
  charge: Charge;
  tabs?: ReactElement;
  editing?: boolean;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const form = useReceipt(saved, editing);
  const { charge, enrollment, expected, reading, cents, on, next } = form;
  const amount = money(cents ?? 0);
  return (
    <Panel
      action={
        form.onlyCredit
          ? formatMessage(copyPt.ledgerUseCredit, money(form.credit))
          : editing
            ? copyPt.saveCorrection
            : on && !plausible(on, today)
              ? formatMessage(copyPt.ledgerRegisterOn, amount, date(on))
              : formatMessage(copyPt.formatRecord, amount)
      }
      extra={form.newTerms ? <Agree form={form} /> : null}
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
      onSubmit={() => {
        const text = editing ? copyPt.ledgerDidCorrectReceipt : copyPt.ledgerDidReceive;
        const more = form.spread?.shares.length ?? 0;
        const name = chargeLabel(charge).toLowerCase();
        const label =
          more > 0
            ? plural(more, [copyPt.ledgerAndOtherOne, copyPt.ledgerAndOtherMany], name)
            : name;
        const did = form.onlyCredit
          ? formatMessage(copyPt.ledgerDidUseCredit, money(form.credit), label)
          : formatMessage(text, amount, date(on), label);
        if (next) save(next, did, onDone, form.extras);
      }}
      ready={next !== null && !form.undecided}
      // Keeping these terms in the enrollment is not saved yet.
      saves={!form.agree}
      sentence={next || form.undecided ? <Outcome form={form} /> : null}
      title={editing ? copyPt.ledgerCorrectReceipt : copyPt.ledgerWhatCameIn}
    >
      {tabs}
      <div className={styles.grid}>
        <Field label={copyPt.ledgerAmountReceived}>
          {(id) => <Money autoFocus id={id} onChange={form.setAmount} value={cents} />}
        </Field>
        <Field label={copyPt.ledgerDayReceived}>
          {(id) => <DateBox id={id} near={charge.due} onCommit={form.setDay} value={on} />}
        </Field>
        <Field label={copyPt.form}>
          {(id) => <MethodPick id={id} onChange={form.setMethod} value={form.method} />}
        </Field>
        <DayShortcuts due={charge.due} on={on} onDay={form.setDay} />
      </div>
      {form.credit > 0 ? (
        <Check checked={form.usesCredit} onChange={form.setWithCredit}>
          {formatMessage(copyPt.ledgerUseCredit, money(form.credit))}
        </Check>
      ) : null}
      {form.weekend ? <Weekend form={form} /> : null}
      {form.refusal ? <DoesNotFit form={form} refusal={form.refusal} /> : null}
      <Amounts form={form} />
      <div className={styles.account}>
        <p aria-live="polite">
          {form.onlyCredit
            ? formatMessage(copyPt.ledgerOnlyCredit, money(form.credit))
            : form.answer === "elsewhere"
              ? formatMessage(
                  copyPt.ledgerReadElsewhere,
                  money((cents ?? 0) - form.surplus),
                  money(form.surplus),
                )
              : readingWords(reading, expected)}
        </p>
        {form.onlyCredit ? null : <Question form={form} />}
        {form.creditStays ? (
          <p className={styles.quiet}>
            {formatMessage(copyPt.ledgerCreditStays, money(reading.extra))}
          </p>
        ) : null}
        {isPaid(charge) ? (
          <Line label={copyPt.ledgerAlreadyIn}>{money(receivedOf(charge))}</Line>
        ) : null}
      </div>
      {form.answer !== "elsewhere" && isUnusual(expected, cents ?? 0) ? (
        <Notice>{copyPt.ledgerUnusualAmount}</Notice>
      ) : null}
      {on > today ? (
        <Notice>
          {copyPt.ledgerFutureDay}{" "}
          <button className={styles.link} onClick={() => form.setDay(today)} type="button">
            {copyPt.ledgerCameToday}
          </button>
        </Notice>
      ) : null}
      {!enrollment && form.overdue ? (
        <p className={styles.quiet}>{copyPt.ledgerLooseLate}</p>
      ) : null}
    </Panel>
  );
}

function Agree({ form }: { form: ReceiptForm }): ReactElement {
  const { reading, monthly } = form;
  return (
    <>
      <Check checked={form.agree} onChange={form.setAgree}>
        {monthly > 0
          ? formatMessage(copyPt.ledgerAgreeBoth, money(reading.lateFee), money(monthly))
          : formatMessage(copyPt.ledgerAgreeFee, money(reading.lateFee))}
      </Check>
      {form.canIncludeLate ? (
        <Check checked={form.withLate} onChange={form.setWithLate}>
          {copyPt.ledgerAgreeLateToo}
        </Check>
      ) : null}
    </>
  );
}

function Weekend({ form }: { form: ReceiptForm }): ReactElement {
  return (
    <Check checked={form.onTime} onChange={form.setOnTime}>
      {formatMessage(copyPt.ledgerCountOnTime, date(form.charge.due))}
    </Check>
  );
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <label className={`${styles.check} ${styles.enter}`}>
      <span className="flex items-start gap-2">
        <Checkbox checked={checked} onCheckedChange={onChange} />
        <span>{children}</span>
      </span>
    </label>
  );
}

/** Something recorded after that day leaves less to receive, or nothing. */
function DoesNotFit({
  form,
  refusal,
}: {
  form: ReceiptForm;
  refusal: ReceiptRefusal;
}): ReactElement {
  const { today } = useStore();
  const fits = refusal.kind === "LEFT_OVER" ? refusal.fitsCents : 0;
  return (
    <Notice>
      {refusal.kind === "LEFT_OVER" && fits > 0
        ? formatMessage(copyPt.ledgerDayLeftOver, date(refusal.through), date(form.on), money(fits))
        : formatMessage(copyPt.ledgerDayNothing, date(form.on))}{" "}
      {fits > 0 ? (
        <button className={styles.link} onClick={() => form.setAmount(fits)} type="button">
          {formatMessage(copyPt.formatUseYear, money(fits))}
        </button>
      ) : null}{" "}
      {form.on === today ? null : (
        <button className={styles.link} onClick={() => form.setDay(today)} type="button">
          {copyPt.ledgerCameToday}
        </button>
      )}
    </Notice>
  );
}

/** What the button is about to write. */
function Outcome({ form }: { form: ReceiptForm }): ReactElement {
  const { charge, next, on, undecided } = form;
  if (undecided)
    return <>{form.answer === "elsewhere" ? copyPt.ledgerPickCharge : copyPt.ledgerSayWhatItIs}</>;
  if (form.spread) {
    const { shares } = form.spread;
    const moved = money(shares.reduce((sum, { cents }) => sum + cents, 0));
    return (
      <>{plural(shares.length, [copyPt.ledgerPaysOtherOne, copyPt.ledgerPaysOtherMany], moved)}</>
    );
  }
  const after = next?.charges.find(({ id }) => id === charge.id);
  const account = next && after ? accountOf(next, after) : null;
  // Credit alone can leave part of it open without any receipt to call it partial.
  const short =
    account &&
    (chargeStatus(account, on) === "partial" ||
      (form.onlyCredit && expectedOn(account, on).total > 0));
  if (!account || !short) return <>{copyPt.ledgerWillBePaid}</>;
  return (
    <>
      {copyPt.ledgerWillBePartialBefore} <strong>{copyPt.ledgerWillBePartialStrong}</strong>
      {formatMessage(copyPt.ledgerWillBePartialAfter, money(expectedOn(account, on).total))}
    </>
  );
}

function DayShortcuts({
  due,
  on,
  onDay,
}: {
  due: string;
  on: string;
  onDay: (iso: string) => void;
}): ReactElement {
  const { today } = useStore();
  return (
    <div className={styles.beside}>
      {on !== due && due <= today ? (
        <button className={styles.link} onClick={() => onDay(due)} type="button">
          {copyPt.ledgerPaidOnDue}
        </button>
      ) : null}
      {on === today ? null : (
        <button className={styles.link} onClick={() => onDay(today)} type="button">
          {on === due ? copyPt.ledgerNoToday : copyPt.ledgerCameToday}
        </button>
      )}
    </div>
  );
}

function Amounts({ form }: { form: ReceiptForm }): ReactElement | null {
  const names = likely(form.expected);
  if (names.length === 0) return null;
  return (
    <div className={styles.amounts}>
      {names.map((name) => (
        <button
          aria-pressed={form.cents === name.cents}
          key={name.id}
          onClick={() => form.choose(name)}
          type="button"
        >
          <span>{name.label}</span>
          <strong>{money(name.cents)}</strong>
        </button>
      ))}
    </div>
  );
}

function Question({ form }: { form: ReceiptForm }): ReactElement | null {
  const { reading, answer, expected } = form;
  const question = readingQuestion(reading);
  if (reading.answers.length === 0) return null;
  return (
    <div className={styles.enter} key={question ?? "agreed"}>
      {question ? (
        <Choice
          label={question}
          onChange={form.setPicked}
          options={answerOptions(reading, form.answers)}
          value={answer}
          wrap
        />
      ) : null}
      {answer === "elsewhere" ? (
        <Elsewhere
          chosen={form.elsewhere}
          left={form.spread?.left ?? form.surplus}
          onChange={form.setElsewhere}
          shares={form.spread?.shares ?? []}
          studentOf={form.studentOf}
          surplus={form.surplus}
          targets={form.targets}
        />
      ) : null}
      {answer === "fee" ? (
        <Split expected={expected} onFee={form.setFee} reading={reading} />
      ) : null}
    </div>
  );
}
