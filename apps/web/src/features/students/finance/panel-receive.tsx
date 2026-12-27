"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Checkbox } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  expectedOn,
  isUnusual,
  takesMoney,
  yearOf,
  type Charge,
} from "@lazuli/domain/student-ledger";
import type { ReceiptRefusal } from "@lazuli/domain";
import { useReceipt, type ReceiptForm } from "./use-receipt";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, DateBox, Field, Money } from "./inputs";
import { rememberVisit } from "./kept";
import { ChargeStatement } from "./charge-statement";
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
import { chargeLabel, feesWords, nameOf } from "./texts";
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
  const { studentId } = useLedger();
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
            : on && !form.dayPending && !plausible(on, today)
              ? formatMessage(copyPt.ledgerRegisterOn, amount, date(on))
              : formatMessage(copyPt.formatRecord, amount)
      }
      extra={form.newTerms && form.needs === null ? <Agree form={form} /> : null}
      note={
        <>
          {formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
          <Resumed form={form} />
        </>
      }
      busy={copyPt.registeringEllipsis}
      onSubmit={() => {
        const text = editing ? copyPt.ledgerDidCorrectReceipt : copyPt.ledgerDidReceive;
        const shares = form.spread?.shares ?? [];
        const own = (cents ?? 0) - shares.reduce((sum, share) => sum + share.cents, 0);
        const label =
          shares.length > 0
            ? sharedLabel({ charge, cents: own }, shares, form.studentOf)
            : chargeLabel(charge).toLowerCase();
        const did = form.onlyCredit
          ? formatMessage(copyPt.ledgerDidUseCredit, money(form.credit), label)
          : formatMessage(text, amount, date(on), label);
        if (!next) return;
        const saved = (): void => {
          form.forget();
          if (!editing && plausible(on, today))
            rememberVisit(studentId, { on, method: form.method });
        };
        save(next, did, onDone, { ...form.extras, saved });
      }}
      ready={next !== null && !form.undecided && !form.noFee}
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
      <Amounts form={form} />
      <Sum form={form} saved={saved} />
      <div className={styles.account}>
        <p aria-live="polite">
          {form.onlyCredit
            ? formatMessage(copyPt.ledgerOnlyCredit, money(form.credit))
            : form.answer === "elsewhere"
              ? formatMessage(
                  // The surplus is over what this day costs, so the discount shows in the numbers.
                  !expected.late && expected.punctual > 0
                    ? copyPt.ledgerReadElsewhereDiscount
                    : copyPt.ledgerReadElsewhere,
                  money((cents ?? 0) - form.surplus),
                  money(form.surplus),
                  money(expected.punctual),
                )
              : form.matched && form.answer === "fee"
                ? sumWords(reading, expected, cents ?? 0)
                : reading.case === "exact"
                  ? exactWords(charge, expected)
                  : readingWords(reading, expected)}
        </p>
        {form.onlyCredit ? null : <Question form={form} />}
        {form.creditStays ? (
          <p className={styles.quiet}>
            {formatMessage(copyPt.ledgerCreditStays, money(reading.extra))}
          </p>
        ) : null}
      </div>
      {form.onlyCredit ? null : <MoreFacts form={form} />}
      {!form.explained &&
      (isUnusual(expected, cents ?? 0) || slippedComma(cents, expected.total)) ? (
        <Notice>{unusualWords(cents ?? 0, expected.total, form.ownCents)}</Notice>
      ) : null}
      {on !== "" && !form.dayPending && yearOf(on) < yearOf(today) && !plausible(on, today) ? (
        <Notice>{formatMessage(copyPt.ledgerOldYear, date(on))}</Notice>
      ) : null}
      {on > today && !form.dayPending ? <Notice>{copyPt.ledgerFutureDay}</Notice> : null}
      {!enrollment && form.overdue ? (
        <p className={styles.quiet}>{copyPt.ledgerLooseLate}</p>
      ) : null}
    </Panel>
  );
}

/**
 * The whole sum when the charge is more than its price: what already came in or went back, a
 * discount or a credit. With an amount typed it is the sum that the button leaves.
 */
function Sum({ form, saved }: { form: ReceiptForm; saved: Charge }): ReactElement | null {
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

function agreeWords(lateFee: number, monthly: number): string {
  if (lateFee === 0) return formatMessage(copyPt.ledgerAgreeInterest, money(monthly));
  return monthly > 0
    ? formatMessage(copyPt.ledgerAgreeBoth, money(lateFee), money(monthly))
    : formatMessage(copyPt.ledgerAgreeFee, money(lateFee));
}

function Agree({ form }: { form: ReceiptForm }): ReactElement {
  const { reading, monthly } = form;
  return (
    <>
      <Check checked={form.agree} onChange={form.setAgree}>
        {agreeWords(reading.lateFee, monthly)}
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

function undecidedWords({ needs, answer, onlySplit }: ReceiptForm): string {
  if (onlySplit) return copyPt.ledgerOnlySplit;
  if (needs !== null) return copyPt.ledgerFeesOverShort;
  return answer === "elsewhere" ? copyPt.ledgerPickCharge : copyPt.ledgerSayWhatItIs;
}

/** What the button is about to write. */
function Outcome({ form }: { form: ReceiptForm }): ReactElement {
  const { today } = useStore();
  const { charge, next, undecided } = form;
  if (form.noFee) return <>{copyPt.payFeeMissing}</>;
  if (undecided) return <>{undecidedWords(form)}</>;
  if (form.destinations) return <>{form.destinations}</>;
  const after = next?.charges.find(({ id }) => id === charge.id);
  const account = next && after ? accountOf(next, after) : null;
  // Said as the list will say it once saved: today, after everything on the books, also what
  // happened after the day typed.
  const left = account && takesMoney(account) ? expectedOn(account, today) : null;
  // Credit alone can leave part of it open without any receipt to call it partial.
  const short = account && (chargeStatus(account, today) === "partial" || form.onlyCredit);
  if (!left || left.total <= 0 || !short) return <>{copyPt.ledgerWillBePaid}</>;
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
  const other = reading.answers.find((id) => id !== answer);
  const words = answer && settledWords(reading, answer);
  if (!words || !other) return null;
  const [option] = answerOptions(reading, [other], 0);
  return (
    <p>
      {words}{" "}
      <button className={styles.link} onClick={() => form.setPicked(other)} type="button">
        {option?.label}
      </button>
    </p>
  );
}

function Question({ form }: { form: ReceiptForm }): ReactElement | null {
  const { reading, answer, matched, follows } = form;
  const question = matched ? null : readingQuestion(reading);
  if (reading.answers.length === 0 && !follows) return null;
  return (
    <div className={styles.enter} key={question ?? "agreed"}>
      {question ? (
        <Choice
          label={question}
          onChange={form.setPicked}
          options={answerOptions(reading, form.answers, form.nextReached)}
          value={answer}
        />
      ) : null}
      {matched && answer !== "fee" ? <Settled form={form} /> : null}
      {answer === "elsewhere" ? (
        <Elsewhere
          chosen={form.elsewhere}
          left={form.spread?.left ?? form.surplus}
          nextReached={form.nextTaking}
          onChange={form.setElsewhere}
          shares={form.spread?.shares ?? []}
          studentOf={form.studentOf}
          surplus={form.surplus}
          targets={form.targets}
        />
      ) : null}
      {answer === "fee" || follows ? <Split form={form} /> : null}
    </div>
  );
}
