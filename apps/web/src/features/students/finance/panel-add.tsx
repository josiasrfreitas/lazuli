"use client";
import { useEffect, useRef, type ReactElement } from "react";
import { Button, Checkbox, Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  balanceOf,
  stretched,
  suggestEnrollment,
  withPaidAddition,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Few, dateWaits, Choice, DateBox, Field, MethodPick, Money, Pick } from "./inputs";
import {
  additionOf,
  dueOf,
  feeOf,
  paidOn,
  payerOf,
  pctOf,
  timesOf,
  type AddForm,
  type Addition,
} from "./add-form";
import { BookPick } from "./book-pick";
import { useBooks } from "./books";
import { ADD_KEY, useKept } from "./kept";
import { Notice, Panel } from "./panel";
import { payerLacks, type Payer } from "./payer";
import { PayerPick } from "./payer-pick";
import { Resumed } from "./resumed";
import { hasFullScholarship } from "./scholarship";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { enrollmentName, nameOf } from "./texts";
import styles from "./panel.module.css";

const KINDS: { id: LedgerKind; label: string }[] = [
  { id: "MATERIAL", label: copyPt.book },
  { id: "ENROLLMENT_FEE", label: copyPt.enrollmentFee },
  { id: "TUITION", label: copyPt.tuitionPayment },
  { id: "OTHER", label: copyPt.payOther },
];
const COUNT_DIGITS = 2;
/** Above any installment, for the charge that takes what was paid beyond the amount. */
const APART = 99;

/** The ledger with the new charges, the period they stretch and the money that already came. */
function withAddition(
  ledger: LedgerFacts,
  { rows, paid }: Addition,
  { enrollmentId, apart }: { enrollmentId: string | null; apart: string },
): LedgerFacts {
  const next = stretched<LedgerFacts>(
    { ...ledger, charges: [...ledger.charges, ...rows] },
    enrollmentId,
  );
  return paid
    ? withPaidAddition(next, {
        ...paid,
        apart: { id: apart, description: formatMessage(copyPt.ledgerFeesOf, date(paid.on)) },
      })
    : next;
}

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
export function AddPanel({ stageId = null, book: sells, enrollmentId }: AddProps): ReactElement {
  const { save, open, today, saving } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const { enrollments } = ledger;
  // Closed by the X, by Esc or by opening something else, what was typed waits here: one draft for
  // every way in, so a link to a book finds it too instead of leaving it behind.
  const kept = useKept<Typed>(
    {
      owner: ledger.studentId,
      key: ADD_KEY,
      seen: null,
      inMemory: true,
    },
    {
      kind: sells || stageId || enrollments.length > 0 ? "MATERIAL" : "ENROLLMENT_FEE",
      description: "",
      book: { stageId, name: "" },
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
  const { value: typed, set } = kept;
  const { kind, choice } = typed;
  const due = typed.due ?? dueOf(ledger, kind, today);
  const form: AddForm = { ...typed, due };
  const books = useBooks(kind === "MATERIAL");
  useFreshPrices(books.retry);
  // A book chosen by a link has no name until the catalog arrives.
  const chosen = form.book.stageId;
  const book = chosen
    ? { stageId: chosen, name: books.nameOf(chosen) ?? form.book.name }
    : form.book;
  const enrollment =
    choice === null
      ? suggestEnrollment(enrollments, due)
      : (enrollments.find(({ id }) => id === choice) ?? null);
  const price =
    kind === "MATERIAL" && chosen ? books.priceOf(chosen, enrollment?.contractId ?? null) : null;
  const cents = form.cents === undefined ? price : form.cents;
  const { payer: known } = ledger.details;
  // A contract already says who pays; anything else may be of another person.
  const asksPayer = !enrollment?.contractId;
  const payer = payerOf(form, { known });
  const sold =
    kind === "MATERIAL" && chosen
      ? ledger.details.soldBooks.filter((sale) => sale.stageId === chosen)
      : [];
  const added = additionOf(
    { ...form, book },
    {
      newId,
      enrollment,
      today,
      cents,
      seenPrice: price,
      soldBefore: sold.map(({ orderId }) => orderId),
      asksPayer,
      known,
    },
  );
  const { rows, total, free } = added;
  const fee = feeOf(ledger, { kind, enrollment });
  const ready = added.ready && !fee;
  const times = timesOf(form);
  const next = withAddition(ledger, added, {
    enrollmentId: kind === "TUITION" ? (enrollment?.id ?? null) : null,
    apart: newId(APART),
  });
  // Only a tuition takes the period along, which nobody would look for here.
  const end = next.enrollments.find(({ id }) => id === enrollment?.id)?.end;
  useProposal(rows.length > 0 && total > 0 && !fee ? next : null);
  const each = money(rows[0]?.cents ?? cents ?? 0);
  // The cents that do not divide fall on the last one.
  const last = rows.at(-1)?.cents ?? 0;
  const parts =
    times > 1 && last !== rows[0]?.cents
      ? formatMessage(copyPt.ledgerPartsUneven, times - 1, each, money(last))
      : formatMessage(copyPt.ledgerParts, times, each);
  const warnings = [
    sold[0] && formatMessage(copyPt.ledgerBookAnother, date(sold[0].on)),
    kind === "TUITION" && hasFullScholarship(ledger, enrollment) && copyPt.ledgerSponsoredTuition,
    enrollment &&
      end &&
      end !== enrollment.end &&
      formatMessage(copyPt.ledgerStretches, date(enrollment.end), date(end)),
  ].filter((text) => typeof text === "string");
  // Said only once there is an amount, when the button would otherwise be off without a word.
  const missing =
    cents === null || cents === undefined || fee
      ? null
      : missingIn({ ...form, book }, { cents, asksPayer, payer });
  const first = added.paid && next.charges.find(({ id }) => id === added.paid?.chargeId);
  const left = first ? balanceOf(accountOf(next, first)) : 0;
  const submit = (again: boolean): void => {
    const what = nameOf({ kind, description: rows[0]?.description ?? book.name });
    let text = formatMessage(copyPt.ledgerDidAdd, what, each, date(due));
    if (free) text = formatMessage(copyPt.ledgerDidGiveBook, book.name);
    else if (times > 1)
      text = formatMessage(copyPt.ledgerDidAddMany, what, parts, money(total), date(due));
    save(
      next,
      text,
      () => {
        if (again) {
          set({
            cents: undefined,
            received: null,
            description: "",
            book: { stageId: null, name: "" },
            pct: null,
            reason: "",
            paid: false,
            on: "",
          });
          // What stays is of the one already launched: nothing new was typed yet.
          kept.forget();
        } else open({ kind: "home" });
      },
      { ...added.extras, saved: kept.forget },
    );
  };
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
      extra={
        warnings.length > 0 ? (
          <Notice>
            {warnings.map((text) => (
              <span className={styles.warning} key={text}>
                {text}
              </span>
            ))}
          </Notice>
        ) : null
      }
      note={
        <>
          {copyPt.ledgerAddNote}
          <Resumed kept={kept} />
        </>
      }
      onSubmit={() => submit(false)}
      ready={ready}
      saves
      // The amount is of each installment: the whole is said beside the button, before it counts.
      sentence={
        missing ??
        (left > 0 ? formatMessage(copyPt.ledgerAddLeft, money(left)) : null) ??
        (times > 1 && total > 0
          ? formatMessage(copyPt.ledgerAddTotal, parts, money(total), date(rows.at(-1)?.due))
          : null)
      }
      title={copyPt.ledgerAddCharge}
    >
      <Choice
        hidden
        label={copyPt.type}
        onChange={(value) => set({ kind: value, cents: form.cents ?? undefined })}
        options={KINDS}
        value={kind}
      />
      {kind === "MATERIAL" ? (
        <BookPick
          books={books}
          onChange={(next) =>
            // Another book has another price; typing a name does not touch the amount.
            set(next.stageId === chosen ? { book: next } : { book: next, cents: undefined })
          }
          told={sold.length > 0}
          value={book}
        />
      ) : null}
      <What cents={cents} form={form} set={set} times={times} />
      {kind === "MATERIAL" && chosen && cents === null && !books.loading ? (
        <p className={styles.quiet}>{copyPt.ledgerBookNoPrice}</p>
      ) : null}
      {kind === "MATERIAL" && chosen ? (
        <BookScholarship charged={total} form={form} free={free} full={cents === 0} set={set} />
      ) : null}
      {enrollments.length > 0 ? (
        <Belongs enrollment={enrollment} form={form} outside={added.outside} set={set} />
      ) : null}
      {fee ? (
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
      ) : null}
      {asksPayer ? <PayerPick onChange={(payer) => set({ payer })} value={payer} /> : null}
      {free ? null : (
        <AlreadyPaid
          each={rows[0]?.cents ?? null}
          form={form}
          on={paidOn(due, today)}
          set={set}
          times={times}
        />
      )}
    </Panel>
  );
}

type Lacks = { cents: number; asksPayer: boolean; payer: Payer | null };
/** The first thing still to be answered, said beside a button that is off. */
function missingIn(form: AddForm, { cents, asksPayer, payer }: Lacks): string | null {
  const { kind, book, pct } = form;
  if (kind === "MATERIAL" && !book.stageId && !book.name.trim()) return copyPt.chooseTheBook;
  if (kind === "OTHER" && !form.description.trim()) return copyPt.chargeWhatMissing;
  if (book.stageId && kind === "MATERIAL" && (cents === 0 || pct !== null)) {
    if (cents > 0 && pctOf(form) === null) return copyPt.ledgerPctMissing;
    if (!form.reason.trim()) return copyPt.enterTheReasonForTheScholarship;
  }
  return asksPayer ? payerLacks(payer) : null;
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

function What({
  form,
  set,
  times,
  cents,
}: PartProps & { times: number; cents: number | null }): ReactElement {
  const book = form.kind === "MATERIAL";
  const each = times > 1 ? copyPt.ledgerAmountEach : copyPt.amount;
  return (
    <div className={styles.grid}>
      <Field label={book ? copyPt.ledgerBookPrice : each}>
        {(id) => (
          <Money
            autoFocus={!book}
            id={id}
            onChange={(value) => set({ cents: value })}
            value={cents}
          />
        )}
      </Field>
      <Field label={times > 1 ? copyPt.value1StDueDate : copyPt.dueDate}>
        {(id) => <DateBox id={id} onCommit={(due) => set({ due })} value={form.due} />}
      </Field>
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
      <Field label={copyPt.ledgerHowMany}>
        {(id) => (
          <Few>
            <Input
              id={id}
              inputMode="numeric"
              onChange={(event) =>
                set({ count: event.target.value.replaceAll(/\D/gu, "").slice(0, COUNT_DIGITS) })
              }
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
  const { enrollments } = useLedger();
  let hint: string | undefined;
  if (enrollment && outside)
    hint = formatMessage(copyPt.ledgerOutsidePeriod, date(enrollment.start), date(enrollment.end));
  else if (enrollment && form.choice === null)
    hint = formatMessage(copyPt.ledgerFallsIn, date(form.due), enrollmentName(enrollment));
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
              label: `${enrollmentName(item)}, ${formatMessage(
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
