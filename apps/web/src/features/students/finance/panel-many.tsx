"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  baseOf,
  editMany,
  enrollmentOf,
  isOverdue,
  isPaid,
  receivedOf,
  sameFacts,
  takesMoney,
  withPaidAddition,
  type Charge,
  type DateReading,
  type EditedMany,
  type Kept,
  type KeptWhy,
  type LedgerFacts,
  type ManyDeed,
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

/** Each one received its own amount on its due date, or today when that is still to come. */
function paidOnDue(
  ledger: LedgerFacts,
  { rows, today, newId }: { rows: Charge[]; today: string; newId: (index: number) => string },
): EditedMany<LedgerFacts> {
  let next = ledger;
  const kept: Kept[] = [];
  for (const [index, charge] of rows.entries()) {
    const cents = baseOf(charge, enrollmentOf(charge, ledger.enrollments));
    const owes = takesMoney(accountOf(ledger, charge));
    if (isPaid(charge) || !owes || cents === 0) {
      let why: KeptWhy = owes && isPaid(charge) ? "partial" : "paid";
      if (charge.canceled) why = "canceled";
      kept.push({ charge, why });
      continue;
    }
    next = withPaidAddition(next, {
      chargeId: charge.id,
      id: newId(index * 2),
      on: charge.due < today ? charge.due : today,
      cents,
      method: null,
      apart: { id: newId(index * 2 + 1), description: "" },
    });
  }
  return { ledger: next, asked: [], surplus: 0, kept };
}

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
  const asked = manyDeed({ deed, cents, months });
  const none: EditedMany<LedgerFacts> = { ledger, asked: [], surplus: 0, kept: [] };
  const work = (reading: DateReading): EditedMany<LedgerFacts> => {
    if (deed === "paid") return paidOnDue(ledger, { rows, today, newId });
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
      action={copyPt.ledgerApply}
      aside={
        <Button onClick={clear} size="sm" type="button" variant="ghost">
          {copyPt.clearSelection}
        </Button>
      }
      closable={false}
      note={formatMessage(copyPt.formatOutstanding, money(owedOf(ledger, rows, today)))}
      onSubmit={() => {
        const said = [more.asked.length > 0 ? WHY_LABEL[why] : "", reason.trim()];
        const text = plural(reached.length, DONE[deed], money(cents ?? 0));
        save(next, withReason(text, said.filter(Boolean).join("; ")), clear);
      }}
      ready={changed && reasonGiven(reason, length)}
      saves
      sentence={changed ? copyPt.ledgerInPencil : ""}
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
