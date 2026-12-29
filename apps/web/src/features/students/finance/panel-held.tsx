"use client";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  accountOf,
  expectedOn,
  feesAgreedWith,
  lastHeld,
  sameFacts,
  takesMoney,
  withoutAgreedFees,
  type Charge,
  type StandingFees,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { FeesStay, FeesUndone, didUndoWords } from "./agree-fees";
import { DateBox, Field, MethodPick, Money } from "./inputs";
import { Panel } from "./panel";
import { withReason } from "./reason";
import type { LedgerExtras } from "./use-ledger-saving";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf, type Told } from "./texts";
import styles from "./panel.module.css";

const TYPING_MS = 250;

export type HeldPreview = {
  after: StudentLedger | null;
  refused: string | null;
  waiting: boolean;
};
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
}): HeldPreview {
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
  const active = changed && valid;
  const query = trpc.finance.previewStudentLedger.useQuery(asked, {
    enabled: active,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  if (!active || asked !== request || query.isFetching)
    return { after: null, refused: null, waiting: active };
  return { after: query.data ?? null, refused: query.error?.message ?? null, waiting: false };
}

type Fixed = Pick<Charge["receipts"][number], "on" | "method"> & { cents: number | null };
function FixedFields({
  value: { on, cents, method },
  set,
}: {
  value: Fixed;
  set: (patch: Partial<Fixed>) => void;
}): ReactElement {
  return (
    <div className={styles.grid}>
      <Field label={copyPt.ledgerAmountReceived}>
        {(id) => (
          <Money autoFocus id={id} onChange={(next) => set({ cents: next })} value={cents} />
        )}
      </Field>
      <Field label={copyPt.ledgerDayReceived}>
        {(id) => <DateBox id={id} past onCommit={(iso) => set({ on: iso })} value={on} />}
      </Field>
      <Field label={copyPt.form}>
        {(id) => <MethodPick id={id} onChange={(next) => set({ method: next })} value={method} />}
      </Field>
    </div>
  );
}

/** What the charge owes with the receipt fixed or taken back, or why that is not known. */
function owedWords(
  { after, waiting }: HeldPreview,
  { id, today }: { id: string; today: string },
): string {
  const row = after?.charges.find((charge) => charge.id === id);
  if (!after || !row) return waiting ? copyPt.checking : copyPt.ledgerHeldNote;
  const account = accountOf(after, row);
  const owed = takesMoney(account) ? expectedOn(account, today).total : 0;
  return owed > 0 ? formatMessage(copyPt.ledgerLeavesOwed, money(owed)) : copyPt.ledgerWillBePaid;
}
const fixedOf = (last: Charge["receipts"][number] | undefined, today: string): Fixed => ({
  on: last?.on ?? today,
  cents: last?.cents ?? null,
  method: last?.method ?? null,
});

function didWords(
  charge: Charge,
  { told, ...done }: { told: Told } & ({ cents: number; on: string } | { reason: string }),
): string {
  const label = chargeLabel(charge, told).toLowerCase();
  return "reason" in done
    ? withReason(formatMessage(copyPt.ledgerDidWithdraw, label), done.reason)
    : formatMessage(copyPt.ledgerDidCorrectReceipt, money(done.cents), date(done.on), label);
}

const FeesAfter = ({ fees, typing }: { fees: StandingFees; typing: boolean }): ReactElement =>
  typing ? <FeesStay fees={fees} /> : <FeesUndone fees={fees} />;

/** Only a receipt that never came in takes back what was agreed with it. */
function useWithoutFees(
  { after }: HeldPreview,
  {
    charge,
    last,
    typing,
  }: { charge: Charge; last: Charge["receipts"][number] | undefined; typing: boolean },
): { after: HeldPreview["after"]; fees: StandingFees } {
  const ledger = useLedger();
  const receiptId = last?.id;
  const fees = useMemo(
    () => feesAgreedWith(ledger, { chargeId: charge.id, receiptId }),
    [ledger, charge.id, receiptId],
  );
  const without = useMemo(
    () => (after && !typing ? withoutAgreedFees(after, fees) : after),
    [after, typing, fees],
  );
  return { after: without, fees };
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
  const ledger = useLedger();
  const typing = deed === "fix";
  const last = lastHeld(charge) ?? charge.receipts.at(-1);
  const [fixed, setFixed] = useState(() => fixedOf(last, today));
  const cents = fixed.cents ?? 0;
  const receipts = typing
    ? charge.receipts.map((row) => (row === last ? { ...row, ...fixed, cents } : row))
    : charge.receipts.filter((row) => row !== last);
  const text = didWords(charge, {
    told: ledger,
    ...(typing ? { cents, on: fixed.on } : { reason }),
  });
  const preview = useHeldPreview({ charge, receipts, text, refunds: null });
  const { refused } = preview;
  const { after, fees } = useWithoutFees(preview, { charge, last, typing });
  const title = copyPt.ledgerWithdraw;
  useProposal(after);
  const sentence = owedWords(preview, { id: charge.id, today });
  return (
    <Panel
      action={typing ? copyPt.saveCorrection : title}
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge, ledger), date(charge.due))}
      onSubmit={() => {
        if (after) save(after, { text: typing ? text : didUndoWords(fees, text), after: onDone });
      }}
      ready={after !== null}
      saves
      sentence={refused ? <span className={styles.failed}>{refused}</span> : sentence}
      title={typing ? copyPt.ledgerCorrectReceipt : title}
      tone={typing ? "primary" : "destructive"}
    >
      {tabs}
      {typing ? (
        <FixedFields set={(patch) => setFixed((now) => ({ ...now, ...patch }))} value={fixed} />
      ) : null}
      <p className={styles.quiet}>{copyPt.ledgerReceiptHeld}</p>
      <FeesAfter fees={fees} typing={typing} />
    </Panel>
  );
}
