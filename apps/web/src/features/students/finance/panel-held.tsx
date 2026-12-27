"use client";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  accountOf,
  expectedOn,
  sameFacts,
  takesMoney,
  type Charge,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Field, MethodPick, Money } from "./inputs";
import { Panel } from "./panel";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

const TYPING_MS = 250;

/**
 * Something was agreed after this receipt, over what it left. Only the server can redo that, so
 * the result is asked for, and nothing is saved before the answer to what is typed now.
 */
function useHeldPreview(input: { charge: Charge; receipts: Charge["receipts"]; text: string }): {
  after: StudentLedger | null;
  refused: string | null;
  waiting: boolean;
} {
  const { charge, receipts, text } = input;
  const { studentId, version } = useLedger();
  const commandId = useNewIds()(0);
  const changed = !sameFacts(receipts, charge.receipts);
  const wanted = JSON.stringify(receipts);
  const request = useMemo(() => {
    const row = {
      ...charge,
      receipts: JSON.parse(wanted) as Charge["receipts"],
      settled: wanted === "[]" ? null : charge.settled,
    } as LedgerCharge;
    const none = { put: [], remove: [] };
    const charges = { put: [row], remove: [] };
    return { studentId, commandId, version, text, enrollments: none, charges };
  }, [studentId, commandId, version, text, charge, wanted]);
  const [asked, setAsked] = useState(request);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(request), TYPING_MS);
    return () => clearTimeout(timer);
  }, [request]);
  const valid = receipts.every(({ on, cents }) => on !== "" && cents > 0);
  const query = trpc.finance.previewStudentLedger.useQuery(asked, {
    enabled: changed && valid,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const current = changed && valid && asked === request && !query.isFetching;
  return {
    after: current ? (query.data ?? null) : null,
    refused: current ? (query.error?.message ?? null) : null,
    waiting: changed && valid && !current,
  };
}

export function HeldReceiptPanel({
  charge,
  withdraw,
  tabs,
  onDone,
}: {
  charge: Charge;
  withdraw: boolean;
  tabs: ReactElement;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const older = charge.receipts.slice(0, -1);
  const last = charge.receipts.at(-1);
  const [on, setOn] = useState(last?.on ?? today);
  const [cents, setCents] = useState<number | null>(last?.cents ?? null);
  const [method, setMethod] = useState(last?.method ?? null);
  const label = chargeLabel(charge).toLowerCase();
  const receipts =
    withdraw || !last ? older : [...older, { ...last, on, cents: cents ?? 0, method }];
  const text = withdraw
    ? formatMessage(copyPt.ledgerDidWithdraw, label)
    : formatMessage(copyPt.ledgerDidCorrectReceipt, money(cents ?? 0), date(on), label);
  const { after, refused, waiting } = useHeldPreview({ charge, receipts, text });
  useProposal(after);
  const row = after?.charges.find(({ id }) => id === charge.id);
  const account = after && row ? accountOf(after, row) : null;
  const owed = account && takesMoney(account) ? expectedOn(account, today).total : 0;
  let sentence: string = waiting ? copyPt.checking : "";
  if (account)
    sentence =
      owed > 0 ? formatMessage(copyPt.ledgerLeavesOwed, money(owed)) : copyPt.ledgerWillBePaid;
  return (
    <Panel
      action={withdraw ? copyPt.ledgerWithdraw : copyPt.saveCorrection}
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
      onSubmit={() => {
        if (after) save(after, text, onDone);
      }}
      ready={after !== null}
      saves
      sentence={
        refused ? (
          <span className={styles.failed}>{refused}</span>
        ) : (
          sentence || copyPt.ledgerHeldNote
        )
      }
      title={withdraw ? copyPt.ledgerWithdraw : copyPt.ledgerCorrectReceipt}
      tone={withdraw ? "destructive" : "primary"}
    >
      {tabs}
      {withdraw ? null : (
        <div className={styles.grid}>
          <Field label={copyPt.ledgerAmountReceived}>
            {(id) => <Money autoFocus id={id} onChange={setCents} value={cents} />}
          </Field>
          <Field label={copyPt.ledgerDayReceived}>
            {(id) => <DateBox id={id} near={charge.due} onCommit={setOn} value={on} />}
          </Field>
          <Field label={copyPt.form}>
            {(id) => <MethodPick id={id} onChange={setMethod} value={method} />}
          </Field>
        </div>
      )}
      <p className={styles.quiet}>{copyPt.ledgerReceiptHeld}</p>
    </Panel>
  );
}
