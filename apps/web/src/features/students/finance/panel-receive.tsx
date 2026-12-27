"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  agreeableInterest,
  chargeStatus,
  enrollmentOf,
  expectedOn,
  isPaid,
  isWeekendDelay,
  nextCharge,
  openTuition,
  readReceipt,
  receivedOf,
  surplusOf,
  surplusTargets,
  termsAt,
  withAllFreeCredit,
  withReceipt,
  withSpreadReceipt,
  withoutReceipts,
  type Charge,
  type Expected,
  type ReceiptReading,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, MethodPick, Money } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { Elsewhere } from "./receive-elsewhere";
import { answerOptions, readingQuestion, readingWords, type PanelAnswer } from "./reading";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf, plural } from "./texts";
import styles from "./panel.module.css";

const UNUSUAL_SHARE = 0.2;
const USUAL_METHOD = "PIX";

type Named = { id: "fees" | "base" | "on-time"; label: string; cents: number };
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
      <Field label={copyPt.ledgerLateFee}>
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

type Form = ReturnType<typeof useReceipt>;
const FIRST_TARGET = 2;
/** What came in, and what it means: the whole state of the panel. */
function useReceipt(saved: Charge, editing: boolean) {
  const ledger = useLedger();
  const { today } = useStore();
  const newId = useNewIds();
  // Correcting a payment is registering it again, starting from what is written.
  const read = editing ? withoutReceipts(ledger, saved.id) : ledger;
  const [withCredit, setWithCredit] = useState(false);
  const credited = withAllFreeCredit(read, { to: saved.id, today });
  const credit = editing ? 0 : credited.used;
  const usesCredit = withCredit && credit > 0;
  const base = usesCredit ? credited.ledger : read;
  const charge: Charge = base.charges.find(({ id }) => id === saved.id) ?? saved;
  const enrollment = enrollmentOf(charge, base.enrollments);
  const last = editing ? saved.receipts.at(-1) : undefined;
  const usual = ledger.methods.some(({ code }) => code === USUAL_METHOD) ? USUAL_METHOD : null;
  const [on, setOn] = useState(last?.on ?? today);
  const [typed, setTyped] = useState<number | null>(last ? receivedOf(saved) : null);
  const [touched, setTouched] = useState(editing);
  const [method, setMethod] = useState(last ? last.method : usual);
  const [fee, setFee] = useState<number | null>(null);
  const [picked, setPicked] = useState<PanelAnswer | null>(null);
  const [elsewhere, setElsewhere] = useState<readonly string[]>([]);
  const [withoutFees, setWithoutFees] = useState(false);
  const [agree, setAgree] = useState(false);
  const [withLate, setWithLate] = useState(false);
  const [onTime, setOnTime] = useState(true);

  const weekend = isWeekendDelay(charge.due, on);
  // The money keeps its real day; only the account is made as if it were the due date.
  const expected = expectedOn(accountOf(base, charge), weekend && onTime ? charge.due : on);
  const cents = touched ? typed : expected.total;
  const reading = readReceipt({ expected, received: cents ?? 0, typedFee: fee, withoutFees });
  const surplus = reading.extra > 0 ? surplusOf(expected, cents ?? 0, withoutFees) : 0;
  const targets = surplus > 0 ? surplusTargets(base, { except: charge.id, on, surplus }) : [];
  const answers: PanelAnswer[] =
    targets.length > 0 ? [...reading.answers, "elsewhere"] : reading.answers;
  const chosen = answers.find((id) => id === picked);
  const answer = chosen ?? (reading.ask ? null : (answers[0] ?? null));
  const taking = targets.filter((target) => elsewhere.includes(target.charge.id));
  const agreed = enrollment ? termsAt(enrollment, charge.due) : null;
  const monthly = agreeableInterest(reading.interest, expected.days, charge.cents);
  const newTerms =
    enrollment !== undefined &&
    charge.kind === "TUITION" &&
    !charge.extended &&
    answer === "fee" &&
    reading.lateFee + monthly > 0 &&
    (reading.lateFee !== (agreed?.lateFee ?? 0) || reading.interest !== expected.interest);
  const oldestLate = enrollment
    ? openTuition(base.charges, enrollment.id).find(
        (row) => row.id !== charge.id && row.due < today,
      )
    : undefined;
  const filled = cents !== null && cents > 0 && on !== "";
  // The credit alone may be all there is to register.
  const onlyCredit = usesCredit && !cents;
  const undecided =
    (reading.ask && answer === null) || (answer === "elsewhere" && taking.length === 0);
  const money = {
    id: newId(0),
    on,
    cents: cents ?? 0,
    method,
    expected,
    apart: { id: newId(1), description: formatMessage(copyPt.ledgerFeesOf, date(charge.due)) },
  };
  const spread =
    filled && answer === "elsewhere"
      ? withSpreadReceipt(base, charge, {
          ...money,
          withoutFees,
          targets: taking.map((target, index) => ({
            chargeId: target.charge.id,
            receiptId: newId(FIRST_TARGET + index),
          })),
        })
      : null;
  const direct =
    filled && answer !== "elsewhere"
      ? withReceipt(base, charge, {
          ...money,
          reading,
          answer,
          agreeFrom: agree && newTerms ? ((withLate ? oldestLate?.due : null) ?? today) : null,
        })
      : null;
  const next = spread?.ledger ?? direct ?? (onlyCredit ? base : null);
  // Only looking at a charge must not make it look paid.
  const looking =
    !touched &&
    on === today &&
    method === usual &&
    fee === null &&
    picked === null &&
    !agree &&
    !usesCredit;
  useProposal(looking || undecided ? null : next);
  return {
    charge,
    enrollment,
    overdue: chargeStatus(accountOf(base, charge), today) === "late",
    expected,
    reading,
    answer,
    answers,
    targets,
    surplus,
    spread,
    elsewhere: taking.map((target) => target.charge.id),
    setElsewhere,
    cents,
    on,
    method,
    agree,
    newTerms,
    monthly,
    withLate,
    canIncludeLate: agree && oldestLate !== undefined,
    weekend,
    onTime,
    next,
    undecided,
    withoutFees,
    creditStays:
      answer === "next" && enrollment !== undefined && nextCharge(base, charge) === undefined,
    credit,
    usesCredit,
    onlyCredit,
    setWithCredit: (use: boolean) => {
      setWithCredit(use);
      // What is left to pay changed, so the amount is suggested again.
      setTouched(false);
      setFee(null);
      setPicked(null);
      setWithoutFees(false);
    },
    setMethod,
    setFee,
    setPicked,
    setAgree,
    setWithLate,
    setOnTime: (next: boolean) => {
      setOnTime(next);
      setFee(null);
    },
    setAmount: (value: number | null) => {
      setTouched(true);
      setTyped(value);
      setFee(null);
    },
    choose: ({ id, cents: value }: Named) => {
      setTouched(true);
      setTyped(value);
      setFee(null);
      setPicked(null);
      setWithoutFees(expected.total > expected.base && id === "base");
    },
    setDay: (iso: string) => {
      setOn(iso);
      setFee(null);
    },
  };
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
            ? copyPt.ledgerSaveCorrection
            : formatMessage(copyPt.ledgerRegisterAmount, amount)
      }
      extra={form.newTerms ? <Agree form={form} /> : null}
      note={formatMessage(copyPt.ledgerChargeDue, nameOf(charge), date(charge.due))}
      onSubmit={() => {
        const text = editing ? copyPt.ledgerDidCorrectReceipt : copyPt.ledgerDidReceive;
        const label = chargeLabel(charge).toLowerCase();
        const did = form.onlyCredit
          ? formatMessage(copyPt.ledgerDidUseCredit, money(form.credit), label)
          : formatMessage(text, amount, date(on), label);
        if (next) save(next, did, onDone);
      }}
      ready={next !== null && !form.undecided}
      sentence={<Outcome form={form} />}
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
        <Field label={copyPt.ledgerMethod}>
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
      {form.answer !== "elsewhere" && reading.extra > expected.base * UNUSUAL_SHARE ? (
        <Notice>{copyPt.ledgerUnusualAmount}</Notice>
      ) : null}
      {on > today ? <Notice>{copyPt.ledgerFutureDay}</Notice> : null}
      {!enrollment && form.overdue ? (
        <p className={styles.quiet}>{copyPt.ledgerLooseLate}</p>
      ) : null}
    </Panel>
  );
}

function Agree({ form }: { form: Form }): ReactElement {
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

function Weekend({ form }: { form: Form }): ReactElement {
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

/** What the button is about to write. */
function Outcome({ form }: { form: Form }): ReactElement {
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

function Amounts({ form }: { form: Form }): ReactElement | null {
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

function Question({ form }: { form: Form }): ReactElement | null {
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
