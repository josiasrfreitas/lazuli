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
import { refundPartKey, useKept } from "./kept";
import { Panel } from "./panel";
import { ProofPicker } from "./panel-facts";
import { useHeldPreview } from "./panel-held";
import { ReturnReason, type RefundKept, type ReturnBox, type Returning } from "./panel-refund";
import { useSendRefundProof } from "./proof-uploads";
import { withReason } from "./reason";
import { useLedger, useNewIds, useProposal, useStore } from "./store";
import { chargeLabel, nameOf, type Told } from "./texts";
import styles from "./panel.module.css";

const USUAL_METHOD = "PIX";
const MAX_REFERENCE = 120;
type Receipt = Charge["receipts"][number];
type Shown = ReturnType<typeof useHeldPreview>;

const changed = (
  receipts: readonly Receipt[],
  { id, cents }: { id: string; cents: number },
): Receipt[] => receipts.map((row) => (row.id === id ? { ...row, cents: row.cents + cents } : row));

function owedWords(after: LedgerFacts, { id, today }: { id: string; today: string }): string {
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
  return shown.after ? <>{owedWords(shown.after, { id, today })}</> : null;
}

const receiptWords = (row: Receipt, way: string | undefined): string =>
  formatMessage(copyPt.ledgerReceiptOption, money(row.cents), date(row.on), way ?? "").trim();

type Part = {
  /** The box last chosen, open again when only this was typed. */
  box: Returning;
  receiptId: string;
  cents: number | null;
  on: string;
  method: string;
  reference: string;
  file: File | null;
};
type Refund = { receiptId: string; on: string; method: string; cents: number };
type PartForm = {
  kept: ReturnType<typeof useKept<Part>>;
  standing: Receipt[];
  receipt: Receipt | undefined;
  tooMuch: boolean;
  /** Null while there is nothing that can go back. */
  refund: Refund | null;
};
function useRefundPart(charge: Charge, isOpen: boolean): PartForm {
  const { today } = useStore();
  const { studentId } = useLedger();
  const standing = charge.receipts.filter(({ cents }) => cents > 0);
  const last = standing.at(-1);
  const kept = useKept<Part>(
    {
      owner: studentId,
      key: refundPartKey(charge.id),
      seen: charge.receipts,
      inMemory: true,
      isOpen,
    },
    {
      box: "part",
      receiptId: last?.id ?? "",
      cents: null,
      on: today,
      method: last?.method ?? USUAL_METHOD,
      reference: "",
      file: null,
    },
  );
  const receipt = standing.find(({ id }) => id === kept.value.receiptId) ?? last;
  return { kept, standing, receipt, ...asked(receipt, kept.value) };
}
function asked(
  receipt: Receipt | undefined,
  { cents, on, method }: Part,
): Pick<PartForm, "tooMuch" | "refund"> {
  if (!receipt || !cents) return { tooMuch: false, refund: null };
  const tooMuch = cents > receipt.cents;
  const valid = cents > 0 && !tooMuch && on !== "";
  return { tooMuch, refund: valid ? { receiptId: receipt.id, on, method, cents } : null };
}

/** Why nothing can go back yet, beside the button that waits for it. */
function missing({ tooMuch, kept }: PartForm): string {
  if (tooMuch) return copyPt.ledgerPartTooMuch;
  return kept.value.cents ? copyPt.ledgerPartDayMissing : copyPt.ledgerPartMissing;
}

function PartSentence({
  form,
  id,
  shown,
}: {
  form: PartForm;
  id: string;
  shown: Shown;
}): ReactElement {
  if (!form.refund) return <>{missing(form)}</>;
  return (
    <>
      {shown.after ? (
        <strong className="block">
          {formatMessage(copyPt.ledgerGiveBackPart, money(form.refund.cents))}
        </strong>
      ) : null}
      <Outcome id={id} shown={shown} />
    </>
  );
}

const notedIn = ({
  reference,
  reason,
}: Pick<Part, "reference"> & { reason: string }): { reference?: string; reason: string } => ({
  ...(reference.trim() && { reference: reference.trim() }),
  reason: reason.trim() || copyPt.exitReasonsNotGiven,
});
function didWords(
  charge: Charge,
  { cents, reason, told }: { cents: number; reason: string; told: Told },
): string {
  const label = chargeLabel(charge, told).toLowerCase();
  return withReason(formatMessage(copyPt.ledgerDidGiveBack, money(cents), label), reason);
}

const receiptsLess = (
  { receipts }: Charge,
  refund: { receiptId: string; cents: number } | null,
): Charge["receipts"] =>
  refund ? changed(receipts, { id: refund.receiptId, cents: -refund.cents }) : receipts;

/** Only a part of a receipt went back: the rest stays paid, and the charge stays open for it. */
export function useRefundPartBox(
  charge: Charge,
  { kept: shared, active, isOpen }: { kept: RefundKept; active: boolean; isOpen: boolean },
): ReturnBox & { kept: PartForm["kept"] } {
  const ledger = useLedger();
  const sendProof = useSendRefundProof(ledger.studentId);
  const refundId = useNewIds()(1);
  const form = useRefundPart(charge, isOpen);
  const { kept } = form;
  const refund = active ? form.refund : null;
  const { file, reference } = kept.value;
  const { reason } = shared.value;
  // What was typed in words does not change the sum, so it never asks for it again.
  const shown = useHeldPreview({
    charge,
    receipts: receiptsLess(charge, refund),
    text: copyPt.refundPart,
    refunds: refund ? [refund] : null,
  });
  return {
    kept,
    next: refund ? shown.after : null,
    text: didWords(charge, { cents: refund?.cents ?? 0, reason, told: ledger }),
    extras: {
      refunds: refund ? [{ id: refundId, ...refund, ...notedIn({ reference, reason }) }] : [],
      saved: () => {
        if (file) sendProof(refundId, file);
      },
    },
    sentence: <PartSentence form={form} id={charge.id} shown={shown} />,
    fields: (
      <>
        <WhichReceipt form={form} />
        <PartFields form={form} />
        <ReturnReason box="part" kept={shared} />
        <PartProof file={file} onFile={(picked) => kept.set({ file: picked })} />
      </>
    ),
  };
}

function WhichReceipt({
  form: { kept, standing, receipt },
}: {
  form: PartForm;
}): ReactElement | null {
  const { methods } = useLedger();
  if (standing.length <= 1) return null;
  const wayOf = (row: Receipt): string | undefined =>
    methods.find(({ code }) => code === row.method)?.name;
  return (
    <Field label={copyPt.ledgerWhichReceipt} wide>
      {(id) => (
        <Pick
          id={id}
          onChange={(receiptId) => kept.set({ receiptId })}
          options={standing.map((row) => ({ id: row.id, label: receiptWords(row, wayOf(row)) }))}
          value={receipt?.id ?? ""}
        />
      )}
    </Field>
  );
}

function PartFields({ form: { kept, receipt, tooMuch } }: { form: PartForm }): ReactElement {
  const { methods } = useLedger();
  const { cents, on, method, reference } = kept.value;
  return (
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
            id={id}
            invalid={tooMuch}
            onChange={(value) => kept.set({ cents: value })}
            value={cents}
          />
        )}
      </Field>
      <Field label={copyPt.itemReturnDate}>
        {(id) => <DateBox id={id} onCommit={(value) => kept.set({ on: value })} past value={on} />}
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
  );
}

function PartProof({
  file,
  onFile,
}: {
  file: File | null;
  onFile: (file: File | null) => void;
}): ReactElement {
  const [fileError, setFileError] = useState<string | null>(null);
  return (
    <div className={styles.quiet}>
      {file ? (
        <>
          {file.name}{" "}
          <button className={styles.link} onClick={() => onFile(null)} type="button">
            {copyPt.payRemoveProof}
          </button>
        </>
      ) : (
        <ProofPicker
          onError={setFileError}
          onFile={(picked) => {
            setFileError(null);
            onFile(picked);
          }}
        />
      )}
      {fileError ? <span className={styles.failed}> {fileError}</span> : null}
    </div>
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
  const ledger = useLedger();
  const { details } = ledger;
  const refunds = details.payments[receiptId]?.returned ?? [];
  // It is still told while the list already shows the charge without it.
  const [refund] = useState(() => refunds.find((row) => row.id === id));
  const [others] = useState(refunds.length - 1);
  const cents = refund?.cents ?? 0;
  const text = formatMessage(
    copyPt.ledgerDidUndoRefund,
    money(cents),
    chargeLabel(charge, ledger).toLowerCase(),
  );
  const undone = [id];
  const shown = useHeldPreview({
    charge,
    receipts: changed(charge.receipts, { id: receiptId, cents }),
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
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge, ledger), date(charge.due))}
      onSubmit={() => {
        if (after) save(after, { text, after: onDone, extras: { undoneRefunds: undone } });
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
