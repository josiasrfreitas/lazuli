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
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { FeesStay, FeesUndone, didUndoWords } from "./agree-fees";
import { DateBox, Field, MethodPick, Money } from "./inputs";
import { Panel } from "./panel";
import type { ReturnBox } from "./panel-refund";
import type { LedgerExtras } from "./use-ledger-saving";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

const TYPING_MS = 250;

type Asked = Pick<Parameters<typeof useHeldPreview>[0], "charge" | "receipts" | "refunds">;
const isFilled = ({ charge, receipts, refunds }: Asked): boolean =>
  receipts.every(
    ({ id, on, cents }) =>
      on !== "" &&
      // One already given back keeps holding nothing.
      (cents > 0 ||
        Boolean(refunds) ||
        charge.receipts.some((row) => row.id === id && row.cents === 0)),
  );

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
  const active = changed && isFilled(input);
  const enabled = active && asked === request;
  const query = trpc.finance.previewStudentLedger.useQuery(asked, {
    // What was asked before the last change has no use anymore.
    enabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  if (!enabled || query.isFetching) return { after: null, refused: null, waiting: active };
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

/** A receipt that came in otherwise than it was written, when something was agreed after it. */
export function FixHeldPanel({
  charge,
  tabs,
  onDone,
}: {
  charge: Charge;
  tabs: ReactElement;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const ledger = useLedger();
  const last = lastHeld(charge) ?? charge.receipts.at(-1);
  const [fixed, setFixed] = useState(() => fixedOf(last, today));
  const cents = fixed.cents ?? 0;
  const text = formatMessage(
    copyPt.ledgerDidCorrectReceipt,
    money(cents),
    date(fixed.on),
    chargeLabel(charge, ledger).toLowerCase(),
  );
  const preview = useHeldPreview({
    charge,
    receipts: charge.receipts.map((row) => (row === last ? { ...row, ...fixed, cents } : row)),
    text,
    refunds: null,
  });
  const { after } = preview;
  useProposal(after);
  return (
    <Panel
      action={copyPt.saveCorrection}
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge, ledger), date(charge.due))}
      onSubmit={() => {
        if (after) save(after, { text, after: onDone });
      }}
      ready={after !== null}
      saves
      sentence={<Owed id={charge.id} preview={preview} />}
      title={copyPt.ledgerCorrectReceipt}
    >
      {tabs}
      <FixedFields set={(patch) => setFixed((now) => ({ ...now, ...patch }))} value={fixed} />
      <p className={styles.quiet}>{copyPt.ledgerReceiptHeld}</p>
      <FeesStay fees={feesAgreedWith(ledger, { chargeId: charge.id, receiptId: last?.id })} />
    </Panel>
  );
}

function Owed({ id, preview }: { id: string; preview: HeldPreview }): ReactElement {
  const { today } = useStore();
  const { refused } = preview;
  return refused ? (
    <span className={styles.failed}>{refused}</span>
  ) : (
    <>{owedWords(preview, { id, today })}</>
  );
}

/** The last receipt never came in, and something was agreed over it: the result comes first. */
export function useMistakeBox(charge: Charge, active: boolean): ReturnBox {
  const ledger = useLedger();
  const last = lastHeld(charge);
  const receiptId = last?.id;
  const text = formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge, ledger).toLowerCase());
  const preview = useHeldPreview({
    charge,
    receipts: active ? charge.receipts.filter((row) => row !== last) : charge.receipts,
    text,
    refunds: null,
  });
  const fees = useMemo(
    () => feesAgreedWith(ledger, { chargeId: charge.id, receiptId }),
    [ledger, charge.id, receiptId],
  );
  // Only a receipt that never came in takes back what was agreed with it.
  const next = useMemo(
    () => preview.after && withoutAgreedFees(preview.after, fees),
    [preview.after, fees],
  );
  return {
    next,
    text: didUndoWords(fees, text),
    extras: {},
    sentence: (
      <>
        {next ? (
          <strong className="block">
            {formatMessage(copyPt.ledgerTakeOff, money(last?.cents ?? 0))}
          </strong>
        ) : null}
        <Owed id={charge.id} preview={preview} />
      </>
    ),
    fields: (
      <>
        <p className={styles.quiet}>{copyPt.ledgerReceiptHeld}</p>
        <FeesUndone fees={fees} />
      </>
    ),
  };
}
