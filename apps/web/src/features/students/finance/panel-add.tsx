"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Button, Checkbox, Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { type Charge, type LedgerEnrollment, type LedgerKind } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Few, dateWaits, Choice, DateBox, Field, MethodPick, Money, Pick } from "./inputs";
import { dueOf, paidOn, payerOf, pctOf, type AddForm } from "./add-form";
import {
  bookIn,
  choicesOf,
  didWords,
  sentenceOf,
  warningsOf,
  workOf,
  type Books,
  type Work,
} from "./add-work";
import { BookPick } from "./book-pick";
import { useBooks } from "./books";
import { ADD_KEY, useKept } from "./kept";
import { Notice, Panel } from "./panel";
import { PayerPick } from "./payer-pick";
import { Resumed } from "./resumed";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { enrollmentName } from "./texts";
import { countText } from "./whole-number";
import styles from "./panel.module.css";

const KINDS: { id: LedgerKind; label: string }[] = [
  { id: "MATERIAL", label: copyPt.book },
  { id: "ENROLLMENT_FEE", label: copyPt.enrollmentFee },
  { id: "TUITION", label: copyPt.tuitionPayment },
  { id: "OTHER", label: copyPt.payOther },
];

/** Reads the prices again once the server says that they are others. */
function useFreshPrices(retry: () => void): void {
  const { failure } = useStore();
  const latest = useRef(retry);
  latest.current = retry;
  const changed = typeof failure === "object" && failure?.conflict === true;
  useEffect(() => {
    if (changed) latest.current();
  }, [changed]);
}

/** Without a due date, it follows the day suggested for that kind of charge. */
type Typed = Omit<AddForm, "due"> & { due: string | null };
type AddProps = {
  stageId?: string | null;
  book?: boolean | undefined;
  /** The one it was asked from, already chosen. */
  enrollmentId?: string | undefined;
};
function useTyped({ stageId, book, enrollmentId }: AddProps): ReturnType<typeof useKept<Typed>> {
  const { studentId, enrollments } = useLedger();
  // Closed by the X, by Esc or by opening something else, what was typed waits here: one draft for
  // every way in, so a link to a book finds it too instead of leaving it behind.
  return useKept<Typed>(
    {
      owner: studentId,
      key: ADD_KEY,
      seen: null,
      inMemory: true,
    },
    {
      kind: book || stageId || enrollments.length > 0 ? "MATERIAL" : "ENROLLMENT_FEE",
      description: "",
      book: { stageId: stageId ?? null, name: "" },
      cents: undefined,
      due: null,
      count: "1",
      choice: enrollmentId ?? null,
      payer: undefined,
      pct: null,
      reason: "",
      paid: false,
      on: "",
      received: null,
      method: "PIX",
    },
  );
}

const EMPTIED = {
  cents: undefined,
  received: null,
  description: "",
  book: { stageId: null, name: "" },
  pct: null,
  reason: "",
  paid: false,
  on: "",
} satisfies Partial<Typed>;

export function AddPanel(props: AddProps): ReactElement {
  const { save, open, today, saving } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const kept = useTyped(props);
  const { value: typed, set } = kept;
  const { kind } = typed;
  const books = useBooks(kind === "MATERIAL");
  useFreshPrices(books.retry);
  const due = typed.due ?? dueOf(ledger, { kind, today });
  const form: AddForm = { ...typed, due, book: bookIn(typed.book, books) };
  const work = workOf(ledger, {
    choices: choicesOf(ledger, { form, books }),
    newId,
    today,
    isAgreed: books.isAgreed,
  });
  const { added, fee, next, sold, over } = work;
  const ready = added.ready && !fee && !over;
  const [typing, setTyping] = useState(false);
  useProposal(added.total > 0 && !fee ? next : null);
  const submit = (again: boolean): void =>
    save(next, {
      text: didWords(work),
      after: () => {
        if (again) {
          set(EMPTIED);
          // What stays is of the one already launched: nothing new was typed yet.
          kept.forget();
        } else open({ kind: "home" });
      },
      extras: { ...added.extras, saved: kept.forget },
    });
  return (
    <Panel
      action={sold.length > 0 ? copyPt.ledgerSellAgain : copyPt.renewalGoFill}
      aside={
        <Button
          disabled={!ready || saving}
          onClick={(event) => {
            if (!dateWaits(event.currentTarget.closest("form"))) submit(true);
          }}
          size="sm"
          type="button"
          variant="ghost"
        >
          {copyPt.ledgerAddAnother}
        </Button>
      }
      // Beside the button, since the fields above may scroll: what may change the decision.
      extra={<Warnings warnings={warningsOf(ledger, work)} />}
      note={
        <>
          {copyPt.ledgerAddNote}
          <Resumed kept={kept} />
        </>
      }
      onSubmit={() => submit(false)}
      onTyping={setTyping}
      ready={ready}
      saves
      sentence={sentenceOf(work, ledger.details.payer)}
      title={copyPt.ledgerAddCharge}
      whole
    >
      <Fields books={books} set={set} work={typing ? { ...work, over: null } : work} />
    </Panel>
  );
}

function Warnings({ warnings }: { warnings: string[] }): ReactElement | null {
  if (warnings.length === 0) return null;
  return (
    <Notice>
      {warnings.map((text) => (
        <span className={styles.warning} key={text}>
          {text}
        </span>
      ))}
    </Notice>
  );
}

type WorkProps = { work: Work; books: Books; set: PartProps["set"] };
function Fields({ work, books, set }: WorkProps): ReactElement {
  const { today } = useStore();
  const { enrollments, details } = useLedger();
  const { form, added, times, cents, enrollment, fee, sold } = work;
  return (
    <>
      <Choice
        hidden
        label={copyPt.type}
        onChange={(value) => set({ kind: value, cents: form.cents ?? undefined })}
        options={KINDS}
        value={form.kind}
      />
      {form.kind === "MATERIAL" ? (
        <BookPick
          books={books}
          onChange={(next) =>
            // Another book has another price, which never replaces what somebody typed.
            set({ book: next, ...(next.stageId && { cents: form.cents ?? undefined }) })
          }
          told={sold.length > 0}
          value={form.book}
        />
      ) : null}
      <What
        cents={cents}
        form={form}
        over={work.over}
        source={work.source}
        steady={form.kind === "TUITION" && enrollment !== null}
        set={set}
        times={times}
        wrongTimes={work.wrongTimes}
      />
      {work.selling ? <BookCost books={books} set={set} work={work} /> : null}
      {enrollments.length > 0 ? (
        <Belongs enrollment={enrollment} form={form} outside={added.outside} set={set} />
      ) : null}
      {fee ? <FeeExists fee={fee} /> : null}
      {work.asksPayer ? (
        <PayerPick
          onChange={(payer) => set({ payer })}
          value={payerOf(form, { known: details.payer })}
        />
      ) : null}
      {added.free ? null : (
        <AlreadyPaid
          each={added.rows[0]?.cents ?? null}
          form={form}
          on={paidOn(form.due, today)}
          set={set}
          times={times}
        />
      )}
    </>
  );
}

/** A book of the catalog without a price yet, or with a scholarship on it. */
function BookCost({ work: { form, cents, added }, books, set }: WorkProps): ReactElement {
  return (
    <>
      {cents === null && !books.loading ? (
        <p className={styles.quiet}>{copyPt.ledgerBookNoPrice}</p>
      ) : null}
      <BookScholarship
        charged={added.total}
        form={form}
        free={added.free}
        full={cents === 0}
        set={set}
      />
    </>
  );
}

function FeeExists({ fee }: { fee: Charge }): ReactElement {
  const { open } = useStore();
  return (
    <Notice>
      {formatMessage(copyPt.ledgerFeeExists, money(fee.cents), date(fee.due))}{" "}
      <button
        className={styles.link}
        onClick={() => open({ kind: "charge", id: fee.id })}
        type="button"
      >
        {copyPt.ledgerOpenFee}
      </button>
    </Notice>
  );
}

/** A scholarship on the price of the book; with all of it, nothing is received. */
function BookScholarship({
  form,
  set,
  free,
  full,
  charged,
}: PartProps & { free: boolean; full: boolean; charged: number }): ReactElement {
  if (!full && form.pct === null)
    return (
      <button className={styles.link} onClick={() => set({ pct: "" })} type="button">
        {copyPt.applyScholarship}
      </button>
    );
  return (
    <div className={`${styles.grid} ${styles.enter}`}>
      {full ? null : (
        <Field
          hint={
            charged > 0 && pctOf(form) !== null
              ? formatMessage(copyPt.ledgerScholarshipLeft, money(charged))
              : undefined
          }
          label={copyPt.scholarshipLabel}
        >
          {(id) => (
            <Input
              autoFocus
              id={id}
              inputMode="decimal"
              onChange={(event) => set({ pct: event.target.value })}
              size="sm"
              value={form.pct ?? ""}
            />
          )}
        </Field>
      )}
      <Field
        hint={free ? copyPt.ledgerFreeBookHint : undefined}
        label={free ? copyPt.ledgerFreeBookReason : copyPt.reasonForTheScholarship}
        wide
      >
        {(id) => (
          <Input
            id={id}
            onChange={(event) => set({ reason: event.target.value })}
            size="sm"
            value={form.reason}
          />
        )}
      </Field>
      {full ? null : (
        <button
          className={`${styles.link} ${styles.whole}`}
          onClick={() => set({ pct: null, reason: "" })}
          type="button"
        >
          {copyPt.ledgerNoScholarship}
        </button>
      )}
    </div>
  );
}

type PartProps = { form: AddForm; set: (patch: Partial<AddForm>) => void };

type AmountLineProps = Pick<Work, "source" | "over"> & {
  /** It keeps its place, since the discounts of the enrollment may not fit. */
  steady: boolean;
};
/** Where the amount came from, or why it cannot be charged. */
function AmountLine({ steady, source, over }: AmountLineProps): ReactElement | null {
  if (!steady && !source && !over) return null;
  return (
    <p
      className={`${styles.source} ${over ? styles.wrong : styles.quiet}`}
      data-steady={steady || undefined}
      role={over ? "alert" : undefined}
    >
      {over ?? source}
    </p>
  );
}

function What({
  form,
  set,
  times,
  cents,
  over,
  source,
  steady,
  wrongTimes,
}: PartProps &
  AmountLineProps & {
    times: number;
    cents: number | null;
    wrongTimes: string | null;
  }): ReactElement {
  const book = form.kind === "MATERIAL";
  const each = times > 1 ? copyPt.ledgerAmountEach : copyPt.amount;
  return (
    <div className={styles.grid}>
      <Field label={book ? copyPt.ledgerBookPrice : each}>
        {(id) => (
          <Money
            autoFocus={!book}
            id={id}
            invalid={over !== null}
            onChange={(value) => set({ cents: value })}
            value={cents}
          />
        )}
      </Field>
      <Field label={times > 1 ? copyPt.value1StDueDate : copyPt.dueDate}>
        {(id) => <DateBox id={id} onCommit={(due) => set({ due })} value={form.due} />}
      </Field>
      <AmountLine {...{ steady, source, over }} />
      {book ? null : (
        <Field label={copyPt.description}>
          {(id) => (
            <Input
              id={id}
              onChange={(event) => set({ description: event.target.value })}
              placeholder={form.kind === "OTHER" ? undefined : copyPt.optional}
              size="sm"
              value={form.description}
            />
          )}
        </Field>
      )}
      <Field hint={wrongTimes} label={copyPt.ledgerHowMany} wrong>
        {(id) => (
          <Few>
            <Input
              id={id}
              inputMode="numeric"
              invalid={wrongTimes !== null}
              onChange={(event) => set({ count: countText(event.target.value) })}
              onFocus={(event) => event.currentTarget.select()}
              size="sm"
              value={form.count}
            />
          </Few>
        )}
      </Field>
    </div>
  );
}

function Belongs({
  form,
  set,
  enrollment,
  outside,
}: PartProps & { enrollment: LedgerEnrollment | null; outside: boolean }): ReactElement {
  const ledger = useLedger();
  const { enrollments } = ledger;
  let hint: string | undefined;
  if (enrollment && outside)
    hint = formatMessage(copyPt.ledgerOutsidePeriod, date(enrollment.start), date(enrollment.end));
  else if (enrollment && form.choice === null)
    hint = formatMessage(copyPt.ledgerFallsIn, date(form.due), enrollmentName(enrollment, ledger));
  return (
    <Field hint={hint} label={copyPt.enrollment}>
      {(id) => (
        <Pick
          id={id}
          onChange={(choice) => set({ choice })}
          options={[
            { id: "", label: copyPt.ledgerNoEnrollment },
            ...enrollments.map((item) => ({
              id: item.id,
              label: `${enrollmentName(item, ledger)}, ${formatMessage(
                copyPt.inicioAnswerMonths,
                date(item.start),
                date(item.end),
              )}`,
            })),
          ]}
          value={enrollment?.id ?? ""}
        />
      )}
    </Field>
  );
}

function AlreadyPaid({
  form,
  set,
  times,
  each,
  on: suggested,
}: PartProps & { times: number; each: number | null; on: string }): ReactElement {
  return (
    <>
      <label className={styles.check}>
        <Checkbox checked={form.paid} onCheckedChange={(paid) => set({ paid })} />
        <span>{times > 1 ? copyPt.ledgerFirstPaid : copyPt.ledgerAlreadyPaid}</span>
      </label>
      {form.paid ? (
        <div className={`${styles.grid} ${styles.enter}`}>
          <Field label={copyPt.received}>
            {(id) => (
              <Money
                id={id}
                onChange={(received) => set({ received })}
                value={form.received ?? each}
              />
            )}
          </Field>
          <Field label={copyPt.ledgerDayReceived}>
            {(id) => (
              <DateBox
                id={id}
                near={form.due}
                onCommit={(on) => set({ on })}
                value={form.on || suggested}
              />
            )}
          </Field>
          <Field label={copyPt.form} wide>
            {(id) => (
              <MethodPick id={id} onChange={(method) => set({ method })} value={form.method} />
            )}
          </Field>
        </div>
      ) : null}
    </>
  );
}
