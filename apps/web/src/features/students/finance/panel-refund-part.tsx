"use client";
import { useState, type ReactElement } from "react";
import { Button, Input } from "@lazuli/ui";
import {
  accountOf,
  expectedOn,
  takesMoney,
  type Charge,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { DateBox, Field, Money, Pick } from "./inputs";
import { useKept } from "./kept";
import { Panel } from "./panel";
import { ProofPicker } from "./panel-facts";
import { useHeldPreview } from "./panel-held";
import { useSendRefundProof } from "./proof-uploads";
import { ReasonField, withReason } from "./reason";
import { Resumed } from "./resumed";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

const USUAL_METHOD = "PIX";
const MAX_REFERENCE = 120;
type Receipt = Charge["receipts"][number];
type Shown = ReturnType<typeof useHeldPreview>;

const changed = (receipts: readonly Receipt[], id: string, cents: number): Receipt[] =>
  receipts.map((row) => (row.id === id ? { ...row, cents: row.cents + cents } : row));

function owedWords(after: LedgerFacts, id: string, today: string): string {
  const row = after.charges.find((charge) => charge.id === id);
  const account = row && accountOf(after, row);
  if (!account || !takesMoney(account)) return copyPt.ledgerWillBePaid;
  return formatMessage(copyPt.ledgerLeavesOwed, money(expectedOn(account, today).total));
}

/** What the charge owes after it, as the server worked it out, or why it cannot be. */
function Outcome({ id, shown }: { id: string; shown: Shown }): ReactElement | null {
  const { today } = useStore();
  if (shown.refused) return <span className={styles.failed}>{shown.refused}</span>;
  if (shown.waiting) return <>{copyPt.checking}</>;
  return shown.after ? <>{owedWords(shown.after, id, today)}</> : null;
}

const receiptWords = (row: Receipt, way: string | undefined): string =>
  formatMessage(copyPt.ledgerReceiptOption, money(row.cents), date(row.on), way ?? "").trim();

/** Only a part of a receipt went back: the rest stays paid, and the charge stays open for it. */
export function RefundPartPanel({
  charge,
  tabs,
  reason: given,
  onBack,
  onDone,
}: {
  charge: Charge;
  /** Already told where the money of a receipt is taken back. */
  reason: string;
  tabs: ReactElement;
  onBack: () => void;
  onDone: () => void;
}): ReactElement {
  const { save, today } = useStore();
  const { methods, studentId } = useLedger();
  const sendProof = useSendRefundProof(studentId);
  const refundId = useNewIds()(1);
  const [fileError, setFileError] = useState<string | null>(null);
  const standing = charge.receipts.filter(({ cents }) => cents > 0);
  const last = standing.at(-1);
  const kept = useKept(
    {
      owner: studentId,
      key: `refund-part:${charge.id}`,
      seen: charge.receipts,
      inMemory: true,
    },
    {
      receiptId: last?.id ?? "",
      cents: null as number | null,
      on: today,
      method: last?.method ?? USUAL_METHOD,
      reference: "",
      reason: given,
      file: null as File | null,
    },
  );
  const { cents, on, method, reference, reason, file } = kept.value;
  const receipt = standing.find(({ id }) => id === kept.value.receiptId) ?? last;
  const tooMuch = Boolean(receipt && cents && cents > receipt.cents);
  const valid = receipt !== undefined && cents !== null && cents > 0 && !tooMuch && on !== "";
  const label = chargeLabel(charge).toLowerCase();
  const said = reason.trim() || copyPt.exitReasonsNotGiven;
  const refundOf = (why?: string) =>
    valid
      ? [
          {
            id: refundId,
            receiptId: receipt.id,
            on,
            method,
            cents,
            ...(reference.trim() && { reference: reference.trim() }),
            ...(why && { reason: why }),
          },
        ]
      : null;
  // What was typed in words does not change the sum, so it never asks for it again.
  const shown = useHeldPreview({
    charge,
    receipts: valid ? changed(charge.receipts, receipt.id, -cents) : charge.receipts,
    text: copyPt.refundPart,
    refunds: valid ? [{ receiptId: receipt.id, on, method, cents }] : null,
  });
  const { after } = shown;
  useProposal(after);
  const wayOf = (row: Receipt): string | undefined =>
    methods.find(({ code }) => code === row.method)?.name;
  return (
    <Panel
      action={valid ? formatMessage(copyPt.ledgerGiveBackPart, money(cents)) : copyPt.refundPart}
      aside={
        <Button onClick={onBack} size="sm" type="button" variant="ghost">
          {copyPt.back2}
        </Button>
      }
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
      onSubmit={() => {
        const refunds = refundOf(said);
        if (!after || !refunds) return;
        const text = formatMessage(copyPt.ledgerDidGiveBack, money(cents ?? 0), label);
        save(after, withReason(text, reason), onDone, {
          refunds,
          saved: () => {
            kept.forget();
            if (file) sendProof(refundId, file);
          },
        });
      }}
      ready={after !== null}
      saves
      sentence={<Outcome id={charge.id} shown={shown} />}
      title={copyPt.refundPart}
      tone="destructive"
    >
      {tabs}
      <Resumed kept={kept} />
      {standing.length > 1 ? (
        <Field label={copyPt.ledgerWhichReceipt} wide>
          {(id) => (
            <Pick
              id={id}
              onChange={(receiptId) => kept.set({ receiptId })}
              options={standing.map((row) => ({
                id: row.id,
                label: receiptWords(row, wayOf(row)),
              }))}
              value={receipt?.id ?? ""}
            />
          )}
        </Field>
      ) : null}
      <div className={styles.grid}>
        <Field
          hint={
            receipt ? (
              <span className={tooMuch ? "text-destructive" : undefined}>
                {formatMessage(copyPt.formatPayUpTo, money(receipt.cents))}
              </span>
            ) : null
          }
          label={copyPt.ledgerAmountReturned}
        >
          {(id) => (
            <Money
              autoFocus
              id={id}
              invalid={tooMuch}
              onChange={(value) => kept.set({ cents: value })}
              value={cents}
            />
          )}
        </Field>
        <Field label={copyPt.itemReturnDate}>
          {(id) => (
            <DateBox id={id} onCommit={(value) => kept.set({ on: value })} past value={on} />
          )}
        </Field>
        <Field label={copyPt.formOfReturn}>
          {(id) => (
            <Pick
              id={id}
              onChange={(value) => kept.set({ method: value })}
              options={methods.map(({ code, name }) => ({ id: code, label: name }))}
              value={method}
            />
          )}
        </Field>
        <Field label={copyPt.ledgerReferenceOptional}>
          {(id) => (
            <Input
              autoComplete="off"
              id={id}
              maxLength={MAX_REFERENCE}
              onChange={(event) => kept.set({ reference: event.target.value })}
              size="sm"
              value={reference}
            />
          )}
        </Field>
      </div>
      <ReasonField
        label={copyPt.undoTerminationReason}
        optional
        onChange={(value) => kept.set({ reason: value })}
        value={reason}
      />
      <p className={styles.quiet}>
        {file ? (
          <>
            {file.name}{" "}
            <button className={styles.link} onClick={() => kept.set({ file: null })} type="button">
              {copyPt.payRemoveProof}
            </button>
          </>
        ) : (
          <ProofPicker
            onError={setFileError}
            onFile={(picked) => {
              setFileError(null);
              kept.set({ file: picked });
            }}
          />
        )}
        {fileError ? <span className={styles.failed}> {fileError}</span> : null}
      </p>
    </Panel>
  );
}

/** Takes one refund off by itself, as if that money had never gone back; the others stay. */
export function UndoRefundPanel({
  charge,
  refund: { id, receiptId },
  tabs,
  onBack,
  onDone,
}: {
  charge: Charge;
  refund: { id: string; receiptId: string };
  tabs: ReactElement;
  onBack: () => void;
  onDone: () => void;
}): ReactElement {
  const { save } = useStore();
  const { details } = useLedger();
  const refunds = details.payments[receiptId]?.returned ?? [];
  // It is still told while the list already shows the charge without it.
  const [refund] = useState(() => refunds.find((row) => row.id === id));
  const [others] = useState(refunds.length - 1);
  const cents = refund?.cents ?? 0;
  const text = formatMessage(
    copyPt.ledgerDidUndoRefund,
    money(cents),
    chargeLabel(charge).toLowerCase(),
  );
  const undone = [id];
  const shown = useHeldPreview({
    charge,
    receipts: changed(charge.receipts, receiptId, cents),
    text,
    refunds: null,
    undone,
  });
  const { after } = shown;
  useProposal(after);
  return (
    <Panel
      action={copyPt.ledgerUndoRefund}
      aside={
        <Button onClick={onBack} size="sm" type="button" variant="ghost">
          {copyPt.back2}
        </Button>
      }
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
      onSubmit={() => {
        if (after) save(after, text, onDone, { undoneRefunds: undone });
      }}
      ready={after !== null}
      saves
      sentence={<Outcome id={charge.id} shown={shown} />}
      title={copyPt.ledgerUndoRefund}
      tone="destructive"
    >
      {tabs}
      <p>{formatMessage(copyPt.ledgerRefundWas, money(cents), date(refund?.on ?? charge.due))}</p>
      <p className={styles.quiet}>
        {others > 0 ? `${copyPt.ledgerUndoRefundOthers} ` : ""}
        {copyPt.ledgerUndoRefundNote}
      </p>
    </Panel>
  );
}
