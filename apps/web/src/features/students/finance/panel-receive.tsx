"use client";
import { useState, type ReactElement } from "react";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  expectedOn,
  feesAgreedWith,
  isUnusual,
  takesMoney,
  yearOf,
  type Charge,
  type Expected,
} from "@lazuli/domain/student-ledger";
import type { ReceiptRefusal } from "@lazuli/domain";
import { AgreeFees, FeesStay, didAgreeWords } from "./agree-fees";
import { Check } from "./check";
import { useReceipt, type ReceiptForm } from "./use-receipt";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DISCOUNT_REASON, OwnDiscount, ReasonAsked, reasonGiven, withReason } from "./reason";
import { Choice, DateBox, Field, Money } from "./inputs";
import { rememberVisit } from "./kept";
import { ChargeStatement, type UndoRefund } from "./charge-statement";
import { Notice, Panel } from "./panel";
import { sharedLabel } from "./destinations";
import { MethodField } from "./method-field";
import { CardFacts, MoreFacts } from "./panel-facts";
import { Elsewhere } from "./receive-elsewhere";
import {
  answerOptions,
  exactWords,
  hasMore,
  readingQuestion,
  interestLabel,
  readingWords,
  settledWords,
  slippedComma,
  sumWords,
  unusualWords,
} from "./reading";
import { plausible } from "./read-date";
import { useLedger, useStore } from "./store";
import { chargeLabel, feesWords, nameOf, type Told } from "./texts";
import styles from "./panel.module.css";

/** Beside what was typed, what the agreement says for the day; one press brings it back. */
function Suggested({
  value,
  usual,
  onUse,
}: {
  value: number;
  usual: number;
  onUse: () => void;
}): ReactElement {
  if (value === usual) return <>{usual > 0 ? copyPt.agreed : copyPt.ledgerNotAgreed}</>;
  if (usual === 0) return <>{copyPt.ledgerNotAgreed}</>;
  return (
    <button className={styles.link} onClick={onUse} type="button">
      {formatMessage(copyPt.formatUseYear, money(usual))}
    </button>
  );
}

function Split({ form }: { form: ReceiptForm }): ReactElement {
  const { expected, fees, follows, setPart, needs, cents } = form;
  const parts = [
    { of: "fee", label: copyPt.payLateFee, usual: expected.lateFee },
    { of: "interest", label: interestLabel(expected.days), usual: expected.interest },
  ] as const;
  return (
    <>
      <div className={styles.grid}>
        {parts.map(({ of, label, usual }) => (
          <Field
            hint={
              <Suggested
                onUse={() => setPart(of, follows ? null : usual)}
                usual={usual}
                value={fees[of]}
              />
            }
            key={of}
            label={label}
          >
            {(id) => (
              <Money
                id={id}
                of={expected.base}
                onChange={(typed) => setPart(of, typed ?? 0)}
                value={fees[of]}
              />
            )}
          </Field>
        ))}
      </div>
      {needs === null ? null : (
        <Notice>
          {formatMessage(
            copyPt.ledgerFeesOver,
            money(cents ?? 0),
            money((cents ?? 0) - expected.base),
          )}{" "}
          <button className={styles.link} onClick={form.receiveNeeded} type="button">
            {formatMessage(copyPt.formatReceive, money(needs))}
          </button>
        </Notice>
      )}
    </>
  );
}

/** What the button does, with the day when it is not a likely one. */
function actionWords(form: ReceiptForm, today: string): string {
  const { on, editing, dayPending } = form;
  const amount = money(form.cents ?? 0);
  if (form.onlyCredit) return formatMessage(copyPt.ledgerUseCredit, money(form.credit));
  if (editing) return copyPt.saveCorrection;
  return on && !dayPending && !plausible(on, today)
    ? formatMessage(copyPt.ledgerRegisterOn, amount, date(on))
    : formatMessage(copyPt.formatRecord, amount);
}

/** What the history tells of it. */
function didWords(form: ReceiptForm, told: Told): string {
  const { charge, editing, on, studentOf } = form;
  const cents = form.cents ?? 0;
  const shares = form.spread?.shares ?? [];
  const own = cents - shares.reduce((sum, share) => sum + share.cents, 0);
  const label =
    shares.length > 0
      ? sharedLabel([{ charge, cents: own }, ...shares], { studentOf, told })
      : chargeLabel(charge, told).toLowerCase();
  if (form.onlyCredit) return formatMessage(copyPt.ledgerDidUseCredit, money(form.credit), label);
  const text = editing ? copyPt.ledgerDidCorrectReceipt : copyPt.ledgerDidReceive;
  const did = formatMessage(text, money(cents), date(on), label);
  if (form.oneOff === 0) return didAgreeWords(form, did);
  return withReason(
    formatMessage(copyPt.ledgerDidWithDiscount, did, money(form.oneOff)),
    form.reason,
  );
}

export function ReceivePanel({
  charge: saved,
  tabs,
  editing = false,
  onUndoRefund,
  onDone,
}: {
  charge: Charge;
  tabs?: ReactElement;
  editing?: boolean;
  onUndoRefund?: UndoRefund;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const ledger = useLedger();
  const { studentId } = ledger;
  const form = useReceipt(saved, editing);
  const { charge, on, next, undecided } = form;
  const submit = (): void => {
    if (!next) return;
    const after = (): void => {
      form.forget();
      if (!editing && plausible(on, today)) rememberVisit(studentId, { on, method: form.method });
    };
    save(next, {
      text: didWords(form, ledger),
      after: onDone,
      extras: { ...form.extras, saved: after },
    });
  };
  return (
    <Panel
      action={actionWords(form, today)}
      note={
        <>
          {formatMessage(copyPt.ledgerAmountDue, nameOf(charge, ledger), date(charge.due))}
          <Resumed form={form} />
          <OwnDiscount charge={saved} />
        </>
      }
      busy={copyPt.registeringEllipsis}
      onSubmit={submit}
      ready={next !== null && !undecided && !form.noFee && !lacksReason(form)}
      saves
      sentence={next || undecided ? <Outcome form={form} /> : null}
      title={editing ? copyPt.ledgerCorrectReceipt : copyPt.ledgerWhatCameIn}
    >
      {tabs}
      <CameIn form={form} />
      <Amounts form={form} />
      <Sum form={form} onUndoRefund={onUndoRefund} saved={saved} />
      <Meaning form={form} />
      <AgreedStays charge={saved} editing={editing} />
      {form.onlyCredit ? null : <MoreFacts form={form} />}
      <Unusual form={form} />
    </Panel>
  );
}

/** Correcting a receipt keeps what was agreed with it. */
function AgreedStays({
  charge: { id, receipts },
  editing,
}: {
  charge: Charge;
  editing: boolean;
}): ReactElement | null {
  const ledger = useLedger();
  if (!editing) return null;
  const receiptId = receipts.at(-1)?.id;
  return <FeesStay fees={feesAgreedWith(ledger, { chargeId: id, receiptId })} />;
}

const lacksReason = ({ oneOff, reason }: ReceiptForm): boolean =>
  oneOff > 0 && !reasonGiven(reason, DISCOUNT_REASON);

/** The amount, the day, the method and what else changes the account of that day. */
function CameIn({ form }: { form: ReceiptForm }): ReactElement {
  const { charge, cents, on } = form;
  return (
    <>
      <div className={styles.grid}>
        <Field label={copyPt.ledgerAmountReceived}>
          {(id) => <Money autoFocus id={id} onChange={form.setAmount} value={cents} />}
        </Field>
        <Field
          hint={<DayShortcuts due={charge.due} on={on} onDay={form.setDay} />}
          label={copyPt.ledgerDayReceived}
        >
          {(id) => (
            <DateBox
              id={id}
              past
              onCommit={form.setDay}
              onPending={form.setDayPending}
              value={on}
            />
          )}
        </Field>
        <MethodField onChange={form.setMethod} value={form.method} />
      </div>
      <CardFacts form={form} />
      {form.credit > 0 ? (
        <Check checked={form.usesCredit} onChange={form.setWithCredit}>
          {formatMessage(copyPt.ledgerUseCredit, money(form.credit))}
        </Check>
      ) : null}
      {form.weekend ? <Weekend form={form} /> : null}
      {form.refusal ? <DoesNotFit form={form} refusal={form.refusal} /> : null}
    </>
  );
}

function elsewhereWords({ expected, cents, surplus }: ReceiptForm): string {
  return formatMessage(
    // The surplus is over what this day costs, so the discount shows in the numbers.
    !expected.late && expected.punctual > 0
      ? copyPt.ledgerReadElsewhereDiscount
      : copyPt.ledgerReadElsewhere,
    money((cents ?? 0) - surplus),
    money(surplus),
    money(expected.punctual),
  );
}
/** The amount in one sentence. */
function meaningWords(form: ReceiptForm): string {
  const { charge, reading, expected, answer } = form;
  if (form.onlyCredit) return formatMessage(copyPt.ledgerOnlyCredit, money(form.credit));
  if (answer === "elsewhere") return elsewhereWords(form);
  if (form.matched && answer === "fee")
    return sumWords(reading, { expected, cents: form.cents ?? 0 });
  return reading.case === "exact" ? exactWords(charge, expected) : readingWords(reading, expected);
}

function Meaning({ form }: { form: ReceiptForm }): ReactElement {
  return (
    <div className={styles.account}>
      <p aria-live="polite">{meaningWords(form)}</p>
      {form.onlyCredit ? null : <Question form={form} />}
      {form.creditStays ? (
        <p className={styles.quiet}>
          {formatMessage(copyPt.ledgerCreditStays, money(form.reading.extra))}
        </p>
      ) : null}
    </div>
  );
}

/** What is odd about the amount or the day; it can be registered all the same. */
function Unusual({ form }: { form: ReceiptForm }): ReactElement {
  const { expected, ownCents } = form;
  const { total } = expected;
  const cents = form.cents ?? 0;
  const isOdd = isUnusual(expected, cents) || slippedComma(form.cents, total);
  return (
    <>
      {isOdd && !form.explained ? (
        <Notice>{unusualWords(cents, { total, own: ownCents })}</Notice>
      ) : null}
      {form.dayPending ? null : <UnusualDay on={form.on} />}
      {!form.enrollment && form.overdue ? (
        <p className={styles.quiet}>{copyPt.ledgerLooseLate}</p>
      ) : null}
    </>
  );
}
function UnusualDay({ on }: { on: string }): ReactElement {
  const { today } = useStore();
  return (
    <>
      {on !== "" && yearOf(on) < yearOf(today) && !plausible(on, today) ? (
        <Notice>{formatMessage(copyPt.ledgerOldYear, date(on))}</Notice>
      ) : null}
      {on > today ? <Notice>{copyPt.ledgerFutureDay}</Notice> : null}
    </>
  );
}

/**
 * The whole sum when the charge is more than its price: what already came in or went back, a
 * discount or a credit. With an amount typed it is the sum that the button leaves.
 */
function Sum({
  form,
  saved,
  onUndoRefund,
}: {
  form: ReceiptForm;
  saved: Charge;
  onUndoRefund: UndoRefund | undefined;
}): ReactElement | null {
  const { today } = useStore();
  const ledger = useLedger();
  const { charge, next } = form;
  if (!hasMore(charge)) return null;
  const after = next?.charges.find(({ id }) => id === charge.id);
  const known = new Set(charge.receipts.map(({ id }) => id));
  const entering = after?.receipts.find(({ id }) => !known.has(id))?.id;
  const account = next && after ? accountOf(next, after) : accountOf(ledger, saved);
  return (
    <ChargeStatement
      account={account}
      entering={entering}
      onUndoRefund={onUndoRefund}
      today={today}
      total={next ? copyPt.ledgerStillOpen : copyPt.ledgerOpenToday}
    />
  );
}

/** Said only when something typed before is back, with the way out of it. */
function Resumed({ form }: { form: ReceiptForm }): ReactElement | null {
  const [came] = useState(form.resumed);
  if (!came && !form.changed) return null;
  return (
    <span
      className={styles.resumed}
      data-over={(!form.resumed && !form.changed) || undefined}
      role="status"
    >
      {form.changed
        ? formatMessage(copyPt.ledgerResumedChanged, money(form.expected.total))
        : copyPt.ledgerResumed}{" "}
      <button className={styles.link} onClick={form.restart} type="button">
        {copyPt.discard}
      </button>
    </span>
  );
}

function Weekend({ form }: { form: ReceiptForm }): ReactElement {
  return (
    <Check checked={form.onTime} onChange={form.setOnTime}>
      {formatMessage(copyPt.ledgerCountOnTime, date(form.charge.due))}
    </Check>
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

function undecidedWords({ needs, answer, onlySplit }: ReceiptForm): string {
  if (onlySplit) return copyPt.ledgerOnlySplit;
  if (needs !== null) return copyPt.ledgerFeesOverShort;
  return answer === "elsewhere" ? copyPt.ledgerPickCharge : copyPt.ledgerSayWhatItIs;
}

/** What a charge paid in part still asks, once this is saved. */
function leftIn({ charge, next, onlyCredit }: ReceiptForm, today: string): Expected | null {
  const after = next?.charges.find(({ id }) => id === charge.id);
  if (!next || !after) return null;
  const account = accountOf(next, after);
  // Credit alone can leave part of it open without any receipt to call it partial.
  const short = chargeStatus(account, today) === "partial" || onlyCredit;
  // Said as the list will say it once saved: today, after everything on the books, also what
  // happened after the day typed.
  return short && takesMoney(account) ? expectedOn(account, today) : null;
}

/** What the button is about to write. */
function Outcome({ form }: { form: ReceiptForm }): ReactElement {
  const { today } = useStore();
  if (form.noFee) return <>{copyPt.payFeeMissing}</>;
  if (form.undecided) return <>{undecidedWords(form)}</>;
  if (form.destinations) return <>{form.destinations}</>;
  if (form.oneOff > 0) {
    const paid = formatMessage(copyPt.ledgerWillBePaidWithDiscount, money(form.oneOff));
    return <>{lacksReason(form) ? `${paid} ${copyPt.ledgerDiscountNeedsReason}` : paid}</>;
  }
  const left = leftIn(form, today);
  if (!left || left.total <= 0) return <>{copyPt.ledgerWillBePaid}</>;
  return (
    <>
      {copyPt.ledgerWillBePartialBefore} <strong>{copyPt.ledgerWillBePartialStrong}</strong>
      {formatMessage(
        left.lateFee + left.interest > 0
          ? copyPt.ledgerWillBePartialInterest
          : copyPt.ledgerWillBePartialAfter,
        money(left.total),
        feesWords(left),
      )}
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
    <span className={styles.shortcuts}>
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
    </span>
  );
}

function Amounts({ form }: { form: ReceiptForm }): ReactElement | null {
  const { names, follows, cents } = form;
  if (names.length === 0) return null;
  const pressed = follows ? "fees" : names.find((name) => name.cents === cents)?.id;
  return (
    <div className={styles.amounts}>
      {names.map((name) => (
        <button
          aria-pressed={name.id === pressed}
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

/** The amount already said it. The less usual way stays one press away, and nothing is asked. */
function Settled({ form }: { form: ReceiptForm }): ReactElement | null {
  const { reading, answer } = form;
  if (answer === "fee") return null;
  const other = reading.answers.find((id) => id !== answer);
  const words = answer && settledWords(reading, answer);
  if (!words || !other) return null;
  const [option] = answerOptions(reading, { answers: [other], nextReached: 0 });
  return (
    <p>
      {words}{" "}
      <button className={styles.link} onClick={() => form.setPicked(other)} type="button">
        {option?.label}
      </button>
    </p>
  );
}

function Spreading({ form }: { form: ReceiptForm }): ReactElement {
  const { spread, surplus } = form;
  return (
    <Elsewhere
      chosen={form.elsewhere}
      left={spread?.left ?? surplus}
      nextReached={form.nextTaking}
      onChange={form.setElsewhere}
      shares={spread?.shares ?? []}
      studentOf={form.studentOf}
      surplus={surplus}
      targets={form.targets}
    />
  );
}

/** What did not come in was let go as a discount, and a discount says why. */
function WhyLess({ form }: { form: ReceiptForm }): ReactElement | null {
  if (form.oneOff <= 0) return null;
  return (
    <ReasonAsked
      label={copyPt.ledgerDiscountReason}
      onChange={form.setReason}
      value={form.reason}
    />
  );
}

function Question({ form }: { form: ReceiptForm }): ReactElement | null {
  const { reading, answer, matched, follows } = form;
  if (reading.answers.length === 0 && !follows) return null;
  const question = matched ? null : readingQuestion(reading);
  return (
    <div className={styles.enter} key={question ?? "agreed"}>
      {question ? (
        <Choice
          label={question}
          onChange={form.setPicked}
          options={answerOptions(reading, form)}
          value={answer}
        />
      ) : null}
      {matched ? <Settled form={form} /> : null}
      <WhyLess form={form} />
      {answer === "elsewhere" ? <Spreading form={form} /> : null}
      {answer === "fee" || follows ? <Split form={form} /> : null}
      <AgreeFees form={form} />
    </div>
  );
}
