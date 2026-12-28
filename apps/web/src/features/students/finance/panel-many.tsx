"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  editMany,
  isOverdue,
  isPaid,
  receivedOf,
  sameFacts,
  withPaidOnDue,
  type Charge,
  type DateReading,
  type EditedMany,
  type LedgerFacts,
  type ManyDeed,
  type PaidMany,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { effectOf } from "./edit-deed";
import { WHY_LABEL, WhyChanged, owedOf, whyFacts } from "./edit-parts";
import { Negotiate } from "./finance-more";
import { Choice, Field, Money, MonthStep } from "./inputs";
import { Notice, Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
import { staysWords } from "./stays";
import { useActions, useLedger, useNewIds, useProposal, useStore } from "./store";
import { unfitCharge } from "./terms-fit";
import { chargeLabel, plural, unfitWords } from "./texts";
import type { Ledger } from "./use-ledger-saving";
import styles from "./panel.module.css";

type Deed = "paid" | "cents" | "dates" | "cancel" | "remove";
const DEEDS: { id: Deed; label: string }[] = [
  { id: "paid", label: copyPt.ledgerManyPaid },
  { id: "cents", label: copyPt.ledgerManyAmount },
  { id: "dates", label: copyPt.ledgerManyDates },
  { id: "cancel", label: copyPt.ledgerCancelCharge },
  { id: "remove", label: copyPt.delete },
];
const DONE: Record<Deed, readonly [string, string]> = {
  paid: [copyPt.ledgerDidPayOne, copyPt.ledgerDidPayMany],
  cents: [copyPt.ledgerDidAmountOne, copyPt.ledgerDidAmountMany],
  dates: [copyPt.ledgerDidDateOne, copyPt.ledgerDidDateMany],
  cancel: [copyPt.ledgerDidCancelOne, copyPt.ledgerDidCancelMany],
  remove: [copyPt.ledgerDidRemoveOne, copyPt.ledgerDidRemoveMany],
};

const STAYS = {
  paid: "same",
  cents: "cents",
  dates: "date",
  cancel: "same",
  remove: "same",
} as const;

type Typed = { deed: Deed; cents: number | null; months: number };
function manyDeed({ deed, cents, months }: Typed): ManyDeed | null {
  if (deed === "cents") return cents ? { do: "cents", cents } : null;
  if (deed === "dates") return months === 0 ? null : { do: "months", months };
  return deed === "paid" ? null : { do: deed };
}

/** What moving the chosen ones does to the end of their enrollments. */
function endWords(
  { before, after }: { before: LedgerFacts; after: LedgerFacts },
  rows: readonly Charge[],
): string {
  return before.enrollments
    .filter(({ id }) => rows.some((row) => row.kind === "TUITION" && row.enrollmentId === id))
    .map((was) => {
      const end = after.enrollments.find(({ id }) => id === was.id)?.end ?? was.end;
      return formatMessage(
        end === was.end ? copyPt.ledgerEndStays : copyPt.ledgerEndFollows,
        date(end),
      );
    })
    .join(" ");
}

/** How much the button records, and in how many: the ones that stay as they are do not count. */
function payingWords({ received }: PaidMany<LedgerFacts>, count: number): string {
  const charges = plural(count, [copyPt.ledgerChargeOne, copyPt.formatPayCharges]);
  return formatMessage(copyPt.ledgerRegisterOn, money(received), charges);
}
/** The days that the money is recorded on, for the history. */
function whenWords(span: PaidMany<LedgerFacts>["span"] | undefined): string {
  if (!span) return "";
  const { from, to } = span;
  return from === to
    ? formatMessage(copyPt.formatIn2, date(from))
    : formatMessage(copyPt.formatFromTo2, date(from), date(to));
}

type Form = Typed & { why: DateReading; reason: string; takesDiscount: boolean };
type Work = {
  paying: PaidMany<LedgerFacts> | null;
  more: EditedMany<LedgerFacts>;
  wrong: EditedMany<LedgerFacts>;
};
/** What the deed does to the charges, in each reading of a due date that changes. */
function workOf(
  ledger: LedgerFacts,
  {
    form,
    ...asking
  }: { form: Form; ids: readonly string[]; today: string; newId: (index: number) => string },
): Work {
  const { ids, today, newId } = asking;
  if (form.deed === "paid") {
    const { takesDiscount } = form;
    const paying = withPaidOnDue<LedgerFacts>(ledger, { ids, today, takesDiscount, newId });
    return { paying, more: paying, wrong: paying };
  }
  const deed = manyDeed(form);
  if (!deed) {
    const none: EditedMany<LedgerFacts> = { ledger, asked: [], surplus: 0, kept: [] };
    return { paying: null, more: none, wrong: none };
  }
  const work = (reading: DateReading): EditedMany<LedgerFacts> =>
    editMany<LedgerFacts>(ledger, { ids, deed, today, reading });
  const more = work("more");
  return { paying: null, more, wrong: more.asked.length > 0 ? work("wrong") : more };
}

/** The charges that take a reason for what is done to them, and how long it has to be. */
function lengthOf(deed: Deed, { ledger, rows }: { ledger: Ledger; rows: Charge[] }): number {
  if (deed === "paid" || deed === "dates" || rows.length === 0) return 0;
  return reasonLength(deed, { ledger, rows });
}

const hasMoved = (next: LedgerFacts, ledger: LedgerFacts): boolean =>
  !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments);

function sentenceOf(input: {
  paying: Work["paying"];
  changed: boolean;
  count: number;
  of: number;
}): string {
  const { paying, changed, count, of } = input;
  const pencil = changed ? copyPt.ledgerInPencil : "";
  // Said only when some of them are left out.
  return paying && count < of
    ? `${plural(count, [copyPt.ledgerPaidSomeOne, copyPt.ledgerPaidSomeMany, String(of)])} ${pencil}`
    : pencil;
}

/** The day the picked ones go to, and the end of their enrollments with them. */
function MovedDates({
  after,
  reached,
}: {
  after: LedgerFacts;
  reached: readonly Charge[];
}): ReactElement {
  const before = useLedger();
  return (
    <p aria-live="polite" className={styles.quiet}>
      {plural(reached.length, [copyPt.ledgerOneMoved, copyPt.ledgerManyMoved])}{" "}
      {endWords({ before, after }, reached)}
    </p>
  );
}

/** The first of them that cannot be as it is asked, by its name. */
function overWords(ledger: LedgerFacts, next: LedgerFacts): string | null {
  const unfit = unfitCharge(ledger, next);
  return unfit && `${chargeLabel(unfit.charge, ledger)}: ${unfitWords(unfit)}`;
}
const isReady = (asked: {
  changed: boolean;
  over: string | null;
  reason: string;
  length: number;
}): boolean => asked.changed && asked.over === null && reasonGiven(asked.reason, asked.length);

/** The same deed for every picked line. */
export function ManyPanel({ ids }: { ids: readonly string[] }): ReactElement {
  const { save, today } = useStore();
  const { toggle } = useActions();
  const ledger = useLedger();
  const newId = useNewIds();
  const rows: Charge[] = ledger.charges.filter(({ id }) => ids.includes(id));
  const [form, setForm] = useState<Form>(() => ({
    deed: rows.every((row) => isPaid(row)) ? "cents" : "paid",
    cents: null,
    months: 0,
    why: "more",
    reason: "",
    takesDiscount: true,
  }));
  const { deed, reason } = form;
  const tone = deed === "remove" ? "destructive" : "primary";
  const set = (patch: Partial<Form>): void => setForm((now) => ({ ...now, ...patch }));
  const work = workOf(ledger, { form, ids, today, newId });
  const { ledger: next, kept, surplus } = work[form.why];
  const over = overWords(ledger, next);
  const [typing, setTyping] = useState(false);
  const reached = rows.filter((row) => !kept.some(({ charge }) => charge.id === row.id));
  const length = lengthOf(deed, { ledger, rows: reached });
  const changed = hasMoved(next, ledger);
  useProposal(changed ? next : null);
  const clear = (): void => toggle(ids, false);
  const paying = changed ? work.paying : null;
  return (
    <Panel
      action={paying ? payingWords(paying, reached.length) : copyPt.ledgerApply}
      aside={
        <Button onClick={clear} size="sm" type="button" variant="ghost">
          {copyPt.clearSelection}
        </Button>
      }
      closable={false}
      onTyping={setTyping}
      note={formatMessage(
        paying ? copyPt.ledgerOpenBefore : copyPt.formatOutstanding,
        money(owedOf(ledger, { rows, today })),
      )}
      onSubmit={() =>
        save(next, { text: didWords(form, { work, count: reached.length }), after: clear })
      }
      ready={isReady({ changed, over, reason, length })}
      saves
      sentence={<>{sentenceOf({ paying, changed, count: reached.length, of: rows.length })}</>}
      title={plural(rows.length, [copyPt.ledgerChargeOne, copyPt.formatPayCharges])}
      tone={tone}
    >
      <Asked form={form} over={typing ? null : over} rows={rows} set={set} />
      {deed === "dates" && changed ? <MovedDates after={next} reached={reached} /> : null}
      <Consequences {...{ form, set, work, rows, reached }} surplus={surplus} kept={kept} />
      {length > 0 ? (
        <ReasonField onChange={(text) => set({ reason: text })} value={reason} />
      ) : null}
    </Panel>
  );
}

/** What the history tells of the deed. */
function didWords(
  { deed, cents, why, reason }: Form,
  { work: { more, paying }, count }: { work: Work; count: number },
): string {
  const said = [more.asked.length > 0 ? WHY_LABEL[why] : "", reason.trim()];
  const text = plural(count, [
    ...DONE[deed],
    money(paying ? paying.received : (cents ?? 0)),
    whenWords(paying?.span),
  ]);
  return withReason(text, said.filter(Boolean).join("; "));
}

type Setting = { form: Form; set: (patch: Partial<Form>) => void };
/** The deed, and the value that it takes. */
function Asked({
  form: { deed, cents, months },
  set,
  rows,
  over,
}: Setting & {
  rows: Charge[];
  /** Why one of them cannot have this amount. */
  over: string | null;
}): ReactElement {
  const { today } = useStore();
  const ledger = useLedger();
  const late = rows.filter((row) => isOverdue(accountOf(ledger, row), today)).map(({ id }) => id);
  return (
    <>
      <Choice
        hidden
        label={copyPt.ledgerWhatToDo}
        onChange={(next) => set({ deed: next })}
        options={DEEDS}
        value={deed}
      />
      {late.length > 0 ? <Negotiate chargeIds={late} /> : null}
      {deed === "cents" ? (
        <Field hint={over} label={copyPt.ledgerNewAmountEach} wrong>
          {(id) => (
            <Money
              autoFocus
              id={id}
              invalid={over !== null}
              onChange={(next) => set({ cents: next })}
              value={cents}
            />
          )}
        </Field>
      ) : null}
      {deed === "dates" ? (
        <MonthStep
          label={copyPt.ledgerShiftPicked}
          onChange={(next) => set({ months: next })}
          value={months}
        />
      ) : null}
    </>
  );
}

/** What to know, and to answer, before the button. */
function Consequences({
  form: { deed, why, takesDiscount },
  set,
  work: { paying, more, wrong },
  rows,
  reached,
  kept,
  surplus,
}: Setting & {
  work: Work;
  rows: Charge[];
  reached: Charge[];
  kept: EditedMany<LedgerFacts>["kept"];
  surplus: number;
}): ReactElement {
  const { today } = useStore();
  const ledger = useLedger();
  const stays = staysWords(kept, STAYS[deed]);
  return (
    <>
      {(deed === "cancel" || deed === "remove") && reached.length > 0 ? (
        <p className={styles.ask}>{effectOf(deed, reached.length)}</p>
      ) : null}
      {paying ? (
        <OnTheDue
          onChange={(answer) => set({ takesDiscount: answer })}
          punctual={paying.punctual}
          reached={reached}
          takesDiscount={takesDiscount}
        />
      ) : null}
      {more.asked.length > 0 ? (
        <WhyChanged
          {...whyFacts(
            { before: ledger, more: more.ledger, wrong: wrong.ledger },
            { asked: more.asked, today },
          )}
          onChange={(next) => set({ why: next })}
          value={why}
        />
      ) : null}
      {stays ? <Notice>{stays}</Notice> : null}
      {surplus > 0 ? (
        <Notice>{formatMessage(copyPt.ledgerRecalcSurplus, money(surplus))}</Notice>
      ) : null}
      {deed === "remove" ? <RemovesReceipts rows={rows} /> : null}
    </>
  );
}

/** Each one paid on its due date: with or without the discount of who is punctual. */
function OnTheDue({
  punctual,
  reached,
  takesDiscount,
  onChange,
}: {
  punctual: number;
  reached: Charge[];
  takesDiscount: boolean;
  onChange: (takes: boolean) => void;
}): ReactElement {
  const { today } = useStore();
  return (
    <>
      {punctual > 0 ? (
        <Choice
          label={copyPt.contractTermsPunctuality}
          onChange={(answer) => onChange(answer === "yes")}
          options={[
            { id: "yes", label: formatMessage(copyPt.ledgerPaidWithDiscount, money(punctual)) },
            { id: "no", label: copyPt.ledgerPaidWithout },
          ]}
          value={takesDiscount ? "yes" : "no"}
        />
      ) : null}
      <p className={styles.quiet}>
        {copyPt.ledgerPaidOnDueNote}
        {reached.some(({ due }) => due > today) ? ` ${copyPt.ledgerPaidTodayNote}` : null}
      </p>
    </>
  );
}

function RemovesReceipts({ rows }: { rows: Charge[] }): ReactElement | null {
  const paid = rows.filter((row) => isPaid(row));
  if (paid.length === 0) return null;
  return (
    <Notice>
      {formatMessage(
        copyPt.ledgerRemovesReceiptToo,
        money(paid.reduce((sum, row) => sum + receivedOf(row), 0)),
      )}
    </Notice>
  );
}
