"use client";
import type { ReactElement } from "react";
import { Button, Checkbox, Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  stretched,
  suggestEnrollment,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Few, dateWaits, Choice, DateBox, Field, MethodPick, Money, Pick } from "./inputs";
import { additionOf, feeOf, timesOf, type AddForm } from "./add-form";
import { BookPick } from "./book-pick";
import { useBooks } from "./books";
import { useKept } from "./kept";
import { Notice, Panel } from "./panel";
import { payerLacks } from "./payer";
import { PayerPick } from "./payer-pick";
import { Resumed } from "./resumed";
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

export function AddPanel({ stageId = null }: { stageId?: string | null }): ReactElement {
  const { save, open, today, saving } = useStore();
  const ledger = useLedger();
  const newId = useNewIds();
  const { enrollments } = ledger;
  // Closed by the X, by Esc or by opening something else, what was typed waits here.
  const kept = useKept<AddForm>(
    { owner: ledger.studentId, key: `add:${stageId ?? ""}`, seen: null, inMemory: true },
    {
      kind: stageId || enrollments.length > 0 ? "MATERIAL" : "ENROLLMENT_FEE",
      description: "",
      book: { stageId, name: "" },
      cents: undefined,
      due: today,
      count: "1",
      choice: null,
      payer: null,
      reason: "",
      paid: false,
      on: "",
      received: null,
      method: "PIX",
    },
  );
  const { value: form, set } = kept;
  const { kind, due, choice } = form;
  const books = useBooks(kind === "MATERIAL");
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
  const needsPayer = !ledger.details.payer && !enrollment?.contractId;
  const added = additionOf(
    { ...form, book },
    { newId, enrollment, today, cents, price, needsPayer },
  );
  const { rows, total, free } = added;
  const fee = feeOf(ledger, { kind, enrollment });
  const ready = added.ready && !fee;
  const times = timesOf(form);
  const next = stretched<LedgerFacts>(
    { enrollments, charges: [...ledger.charges, ...rows] },
    enrollment?.id ?? null,
  );
  useProposal(rows.length > 0 && total > 0 && !fee ? next : null);
  const each = money(rows[0]?.cents ?? cents ?? 0);
  // Said only once there is an amount, when the button would otherwise be off without a word.
  let missing: string | null = null;
  if (cents && kind === "MATERIAL" && !chosen && !book.name.trim()) missing = copyPt.chooseTheBook;
  else if (cents && needsPayer) missing = payerLacks(form.payer);
  const submit = (again: boolean): void => {
    const what = nameOf({ kind, description: rows[0]?.description ?? book.name });
    let text = formatMessage(copyPt.ledgerDidAdd, what, each, date(due));
    if (free) text = formatMessage(copyPt.ledgerDidGiveBook, book.name);
    else if (times > 1)
      text = formatMessage(copyPt.ledgerDidAddMany, what, times, each, money(total), date(due));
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
            reason: "",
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
      action={copyPt.renewalGoFill}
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
        (times > 1 && total > 0
          ? formatMessage(copyPt.ledgerAddTotal, times, each, money(total), date(rows.at(-1)?.due))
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
          value={book}
        />
      ) : null}
      <What cents={cents} form={form} set={set} times={times} />
      {kind === "MATERIAL" && chosen && cents === null && !books.loading ? (
        <p className={styles.quiet}>{copyPt.ledgerBookNoPrice}</p>
      ) : null}
      {free ? <FreeBook form={form} set={set} /> : null}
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
      {needsPayer ? <PayerPick onChange={(payer) => set({ payer })} value={form.payer} /> : null}
      {free ? null : (
        <AlreadyPaid each={rows[0]?.cents ?? null} form={form} set={set} times={times} />
      )}
    </Panel>
  );
}

/** Nothing to receive, so the only thing to write is why. */
function FreeBook({ form, set }: PartProps): ReactElement {
  return (
    <div className={`${styles.grid} ${styles.enter}`}>
      <Field hint={copyPt.ledgerFreeBookHint} label={copyPt.ledgerFreeBookReason} wide>
        {(id) => (
          <Input
            id={id}
            onChange={(event) => set({ reason: event.target.value })}
            size="sm"
            value={form.reason}
          />
        )}
      </Field>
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
              placeholder={copyPt.optional}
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
}: PartProps & { times: number; each: number | null }): ReactElement {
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
                value={form.on || form.due}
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
