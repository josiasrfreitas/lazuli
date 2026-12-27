"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import {
  addMonths,
  asMoreTime,
  askedCharges,
  isPaid,
  resettleCredits,
  sameFacts,
  stretched,
  withoutCreditsFrom,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { WHY_LABEL, WhyChanged, whyFacts, type Why } from "./edit-parts";
import { Choice, Field, Money, MonthStep } from "./inputs";
import { Notice, Panel } from "./panel";
import { ReasonField, reasonGiven, reasonLength, withReason } from "./reason";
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

function applied(
  ledger: LedgerFacts,
  input: {
    ids: readonly string[];
    deed: Deed;
    cents: number | null;
    months: number;
    newId: (index: number) => string;
  },
): LedgerFacts {
  const { ids, deed, cents, months, newId } = input;
  const change = (row: Charge): Charge[] => {
    const index = ids.indexOf(row.id);
    if (index === -1) return [row];
    if (deed === "remove") return [];
    if (deed === "cancel") return [{ ...row, canceled: true }];
    if (deed === "cents") return [{ ...row, cents: cents ?? row.cents }];
    if (deed === "dates" && row.extended) return [row];
    if (deed === "dates") return [{ ...row, due: addMonths(row.due, months) }];
    if (isPaid(row)) return [row];
    return [
      { ...row, receipts: [{ id: newId(index), on: row.due, cents: row.cents, method: null }] },
    ];
  };
  let next: LedgerFacts = {
    ...ledger,
    charges: ledger.charges.flatMap((row) => change(row)),
  };
  if (deed === "remove") for (const id of ids) next = withoutCreditsFrom(next, id);
  const chosen = ledger.charges.filter(({ id }) => ids.includes(id));
  for (const id of new Set(chosen.map(({ enrollmentId }) => enrollmentId))) {
    if (!id) continue;
    if (deed === "remove" || deed === "cancel")
      next = resettleCredits<LedgerFacts>(ledger, next, id).ledger;
    next = stretched(next, id);
  }
  return next;
}

/** The same deed for every picked line. */
export function ManyPanel({ ids }: { ids: readonly string[] }): ReactElement {
  const { save, today } = useStore();
  const { toggle } = useActions();
  const ledger = useLedger();
  const newId = useNewIds();
  const rows: Charge[] = ledger.charges.filter(({ id }) => ids.includes(id));
  const paid = rows.filter((row) => isPaid(row));
  const [deed, setDeed] = useState<Deed>(paid.length === rows.length ? "cents" : "paid");
  const [cents, setCents] = useState<number | null>(null);
  const [months, setMonths] = useState(0);
  const [why, setWhy] = useState<Why>("more");
  const [reason, setReason] = useState("");
  const plain = applied(ledger, { ids, deed, cents, months, newId });
  const asked = deed === "dates" ? askedCharges(ledger, plain, today) : [];
  const timed = asked.length > 0 ? asMoreTime<LedgerFacts>(ledger, plain, today) : plain;
  const next = why === "more" ? timed : plain;
  const agreed = deed === "dates" ? rows.filter(({ extended }) => extended).length : 0;
  const length =
    deed === "cents" || deed === "cancel" || deed === "remove"
      ? reasonLength(deed, { ledger, rows })
      : 0;
  const changed =
    !sameFacts(next.charges, ledger.charges) || !sameFacts(next.enrollments, ledger.enrollments);
  useProposal(changed ? next : null);
  const clear = (): void => toggle(ids, false);
  return (
    <Panel
      action={copyPt.ledgerApply}
      aside={
        <Button onClick={clear} size="sm" type="button" variant="ghost">
          {copyPt.clearSelection}
        </Button>
      }
      closable={false}
      note={formatMessage(
        copyPt.inicioPendingTotalShort,
        money(rows.reduce((sum, row) => sum + row.cents, 0)),
      )}
      onSubmit={() => {
        const said = [asked.length > 0 ? WHY_LABEL[why] : "", reason.trim()];
        const text = plural(rows.length, DONE[deed], money(cents ?? 0));
        save(next, withReason(text, said.filter(Boolean).join("; ")), clear);
      }}
      ready={changed && reasonGiven(reason, length)}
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
        wrap
      />
      {deed === "cents" ? (
        <Field label={copyPt.ledgerNewAmountEach}>
          {(id) => <Money autoFocus id={id} onChange={setCents} value={cents} />}
        </Field>
      ) : null}
      {deed === "dates" ? (
        <MonthStep label={copyPt.ledgerShiftPicked} onChange={setMonths} value={months} />
      ) : null}
      {asked.length > 0 ? (
        <WhyChanged
          {...whyFacts({ before: ledger, more: timed, wrong: plain }, asked, today)}
          onChange={setWhy}
          value={why}
        />
      ) : null}
      {agreed > 0 ? (
        <Notice>
          {plural(agreed, [copyPt.ledgerAgreementStaysOne, copyPt.ledgerAgreementStaysMany])}
        </Notice>
      ) : null}
      {length > 0 ? <ReasonField onChange={setReason} value={reason} /> : null}
      {deed === "paid" ? <p className={styles.quiet}>{copyPt.ledgerPaidOnDueNote}</p> : null}
      {deed === "remove" && paid.length > 0 ? (
        <Notice>
          {plural(paid.length, [copyPt.ledgerHasReceiptOne, copyPt.ledgerHasReceiptMany])}
        </Notice>
      ) : null}
    </Panel>
  );
}
