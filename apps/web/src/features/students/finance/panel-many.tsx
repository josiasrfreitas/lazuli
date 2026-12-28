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
import { plural } from "./texts";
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
function endWords(before: LedgerFacts, after: LedgerFacts, rows: readonly Charge[]): string {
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

/** The same deed for every picked line. */
export function ManyPanel({ ids }: { ids: readonly string[] }): ReactElement {
  const { save, today } = useStore();
  const { toggle } = useActions();
  const ledger = useLedger();
  const newId = useNewIds();
  const rows: Charge[] = ledger.charges.filter(({ id }) => ids.includes(id));
  const paid = rows.filter((row) => isPaid(row));
  const late = rows.filter((row) => isOverdue(accountOf(ledger, row), today)).map(({ id }) => id);
  const [deed, setDeed] = useState<Deed>(paid.length === rows.length ? "cents" : "paid");
  const [cents, setCents] = useState<number | null>(null);
  const [months, setMonths] = useState(0);
  const [why, setWhy] = useState<DateReading>("more");
  const [reason, setReason] = useState("");
  const [takesDiscount, setTakesDiscount] = useState(true);
  const asked = manyDeed({ deed, cents, months });
  const none: EditedMany<LedgerFacts> = { ledger, asked: [], surplus: 0, kept: [] };
  const paying =
    deed === "paid"
      ? withPaidOnDue<LedgerFacts>(ledger, { ids, today, takesDiscount, newId })
      : null;
  const work = (reading: DateReading): EditedMany<LedgerFacts> => {
    if (paying) return paying;
    return asked ? editMany<LedgerFacts>(ledger, { ids, deed: asked, today, reading }) : none;
  };
  const more = work("more");
  const wrong = more.asked.length > 0 ? work("wrong") : more;
  const { ledger: next, kept, surplus } = why === "more" ? more : wrong;
  const reached = rows.filter((row) => !kept.some(({ charge }) => charge.id === row.id));
  const length =
    (deed === "cents" || deed === "cancel" || deed === "remove") && reached.length > 0
      ? reasonLength(deed, { ledger, rows: reached })
      : 0;
  const changed =
    !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments);
  useProposal(changed ? next : null);
  const clear = (): void => toggle(ids, false);
  const stays = staysWords(kept, STAYS[deed]);
  return (
    <Panel
      action={paying && changed ? payingWords(paying, reached.length) : copyPt.ledgerApply}
      aside={
        <Button onClick={clear} size="sm" type="button" variant="ghost">
          {copyPt.clearSelection}
        </Button>
      }
      closable={false}
      note={formatMessage(
        paying && changed ? copyPt.ledgerOpenBefore : copyPt.formatOutstanding,
        money(owedOf(ledger, rows, today)),
      )}
      onSubmit={() => {
        const said = [more.asked.length > 0 ? WHY_LABEL[why] : "", reason.trim()];
        const text = plural(
          reached.length,
          DONE[deed],
          money(paying ? paying.received : (cents ?? 0)),
          whenWords(paying?.span),
        );
        save(next, withReason(text, said.filter(Boolean).join("; ")), clear);
      }}
      ready={changed && reasonGiven(reason, length)}
      saves
      sentence={
        <>
          {paying && changed && kept.length > 0
            ? `${plural(reached.length, [copyPt.ledgerPaidSomeOne, copyPt.ledgerPaidSomeMany], String(rows.length))} `
            : ""}
          {changed ? copyPt.ledgerInPencil : ""}
        </>
      }
      title={plural(rows.length, [copyPt.ledgerChargeOne, copyPt.formatPayCharges])}
      tone={deed === "remove" ? "destructive" : "primary"}
    >
      <Choice
        hidden
        label={copyPt.ledgerWhatToDo}
        onChange={setDeed}
        options={DEEDS}
        value={deed}
      />
      {late.length > 0 ? <Negotiate chargeIds={late} /> : null}
      {deed === "cents" ? (
        <Field label={copyPt.ledgerNewAmountEach}>
          {(id) => <Money autoFocus id={id} onChange={setCents} value={cents} />}
        </Field>
      ) : null}
      {deed === "dates" ? (
        <MonthStep label={copyPt.ledgerShiftPicked} onChange={setMonths} value={months} />
      ) : null}
      {deed === "dates" && changed ? (
        <p aria-live="polite" className={styles.quiet}>
          {plural(reached.length, [copyPt.ledgerOneMoved, copyPt.ledgerManyMoved])}{" "}
          {endWords(ledger, next, reached)}
        </p>
      ) : null}
      {(deed === "cancel" || deed === "remove") && reached.length > 0 ? (
        <p className={styles.ask}>{effectOf(deed, reached.length)}</p>
      ) : null}
      {paying && paying.punctual > 0 ? (
        <Choice
          label={copyPt.contractTermsPunctuality}
          onChange={(answer) => setTakesDiscount(answer === "yes")}
          options={[
            {
              id: "yes",
              label: formatMessage(copyPt.ledgerPaidWithDiscount, money(paying.punctual)),
            },
            { id: "no", label: copyPt.ledgerPaidWithout },
          ]}
          value={takesDiscount ? "yes" : "no"}
        />
      ) : null}
      {deed === "paid" ? (
        <p className={styles.quiet}>
          {copyPt.ledgerPaidOnDueNote}
          {reached.some(({ due }) => due > today) ? ` ${copyPt.ledgerPaidTodayNote}` : null}
        </p>
      ) : null}
      {more.asked.length > 0 ? (
        <WhyChanged
          {...whyFacts(
            { before: ledger, more: more.ledger, wrong: wrong.ledger },
            more.asked,
            today,
          )}
          onChange={setWhy}
          value={why}
        />
      ) : null}
      {stays ? <Notice>{stays}</Notice> : null}
      {surplus > 0 ? (
        <Notice>{formatMessage(copyPt.ledgerRecalcSurplus, money(surplus))}</Notice>
      ) : null}
      {deed === "remove" && paid.length > 0 ? (
        <Notice>
          {formatMessage(
            copyPt.ledgerRemovesReceiptToo,
            money(paid.reduce((sum, row) => sum + receivedOf(row), 0)),
          )}
        </Notice>
      ) : null}
      {length > 0 ? <ReasonField onChange={setReason} value={reason} /> : null}
    </Panel>
  );
}
