"use client";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  accountOf,
  expectedOn,
  lastHeld,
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
import { withReason } from "./reason";
import type { LedgerExtras } from "./use-ledger-saving";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

const TYPING_MS = 250;

/**
 * Something was agreed after this receipt, over what it left. Only the server can redo that, so
 * the result is asked for, and nothing is saved before the answer to what is typed now.
 */
export function useHeldPreview(input: {
  charge: Charge;
  receipts: Charge["receipts"];
  text: string;
  refunds: LedgerExtras["refunds"] | null;
  /** Refunds taken off instead, by themselves. */
  undone?: string[];
}): {
  after: StudentLedger | null;
  refused: string | null;
  waiting: boolean;
} {
  const { charge, receipts, text } = input;
  const returned = JSON.stringify(input.refunds ?? null);
  const undone = JSON.stringify(input.undone ?? null);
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
    const refunds = JSON.parse(returned) as LedgerExtras["refunds"] | null;
    return {
      studentId,
      commandId,
      version,
      text,
      enrollments: none,
      charges,
      ...(refunds && { refunds }),
      ...(undone !== "null" && { undoneRefunds: JSON.parse(undone) as string[] }),
    };
  }, [undone, returned, studentId, commandId, version, text, charge, wanted]);
  const [asked, setAsked] = useState(request);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(request), TYPING_MS);
    return () => clearTimeout(timer);
  }, [request]);
  const valid = receipts.every(
    ({ id, on, cents }) =>
      on !== "" &&
      // One already given back keeps holding nothing.
      (cents > 0 ||
        Boolean(input.refunds) ||
        charge.receipts.some((row) => row.id === id && row.cents === 0)),
  );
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
  deed,
  reason,
  tabs,
  onDone,
}: {
  charge: Charge;
  deed: "fix" | "withdraw";
  /** Why a mistake is taken back, when somebody said it. */
  reason: string;
  tabs: ReactElement;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const withdraw = deed === "withdraw";
  const typing = deed === "fix";
  const last = lastHeld(charge) ?? charge.receipts.at(-1);
  const [on, setOn] = useState(last?.on ?? today);
  const [cents, setCents] = useState<number | null>(last?.cents ?? null);
  const [method, setMethod] = useState(last?.method ?? null);
  const label = chargeLabel(charge).toLowerCase();
  const receipts = withdraw
    ? charge.receipts.filter((row) => row !== last)
    : charge.receipts.map((row) =>
        row === last ? { ...row, on, cents: cents ?? 0, method } : row,
      );
  const text = withdraw
    ? withReason(formatMessage(copyPt.ledgerDidWithdraw, label), reason)
    : formatMessage(copyPt.ledgerDidCorrectReceipt, money(cents ?? 0), date(on), label);
  const { after, refused, waiting } = useHeldPreview({
    charge,
    receipts,
    text,
    refunds: null,
  });
  const title = copyPt.ledgerWithdraw;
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
      action={typing ? copyPt.saveCorrection : title}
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
      title={typing ? copyPt.ledgerCorrectReceipt : title}
      tone={typing ? "primary" : "destructive"}
    >
      {tabs}
      {typing ? (
        <div className={styles.grid}>
          <Field label={copyPt.ledgerAmountReceived}>
            {(id) => <Money autoFocus id={id} onChange={setCents} value={cents} />}
          </Field>
          <Field label={copyPt.ledgerDayReceived}>
            {(id) => <DateBox id={id} past onCommit={setOn} value={on} />}
          </Field>
          <Field label={copyPt.form}>
            {(id) => <MethodPick id={id} onChange={setMethod} value={method} />}
          </Field>
        </div>
      ) : null}
      <p className={styles.quiet}>{copyPt.ledgerReceiptHeld}</p>
    </Panel>
  );
}
