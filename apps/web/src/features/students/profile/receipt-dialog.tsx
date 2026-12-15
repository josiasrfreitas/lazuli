"use client";
import { useState, type ReactElement } from "react";
import { Download, Paperclip } from "lucide-react";
import { Button, FileUpload, InlineSkeleton, ToastAlert, formatFileSize } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import {
  MAX_PAYMENT_PROOF_BYTES,
  PAYMENT_PROOF_ACCEPT,
  type FinanceInstallmentRow,
} from "@lazuli/validators";
import { uploadPaymentProof } from "~/features/installments/payment/payment-proof";
import { originLabel } from "~/features/installments/view-model";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { RecordDialog, RecordDialogBody, useArrivalFocus } from "./record-dialog";
import styles from "./receipt-dialog.module.css";

type Payment = RouterOutputs["finance"]["installmentPayments"]["rows"][number];
const LOADING_FACTS = 6;

/** How one charge was paid: the facts of each receipt, its proofs and a place to attach another. */
export function ReceiptDialog({
  open,
  row,
  attach,
  onClose,
}: {
  open: boolean;
  row: FinanceInstallmentRow;
  /** Opened by the clip of the list: start at the file. */
  attach: boolean;
  onClose: () => void;
}): ReactElement {
  const [uploading, setUploading] = useState(false);
  return (
    <RecordDialog
      open={open}
      title={copyPt.receipt2}
      description={receiptSubject(row)}
      onClose={() => {
        if (!uploading) onClose();
      }}
    >
      <RecordDialogBody>
        <Receipts {...{ attach, uploading, setUploading }} installmentId={row.installmentId} />
      </RecordDialogBody>
    </RecordDialog>
  );
}

function receiptSubject(row: FinanceInstallmentRow): string {
  const name = row.material?.name ?? originLabel(row.origin);
  return row.scheduleTotal === 1
    ? name
    : formatMessage(copyPt.formatInstallmentOf2, name, row.sequenceNumber, row.scheduleTotal);
}

type UploadState = { uploading: boolean; setUploading: (value: boolean) => void };

function Receipts({
  installmentId,
  attach,
  ...upload
}: UploadState & { installmentId: string; attach: boolean }): ReactElement {
  const query = trpc.finance.installmentPayments.useQuery({ installmentId });
  if (query.isError)
    return (
      <ToastAlert variant="destructive">
        {copyPt.couldNotLoadPayments}{" "}
        <Button variant="link" onClick={() => void query.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!query.data) return <ReceiptLoading />;
  if (query.data.rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground">{copyPt.noReceiptLinkedToThisInstallment}</p>
    );
  return <ReceiptList payments={query.data.rows} attach={attach} {...upload} />;
}

function ReceiptList({
  payments,
  attach,
  ...upload
}: UploadState & { payments: Payment[]; attach: boolean }): ReactElement {
  useArrivalFocus();
  return (
    <div className={styles.receipts}>
      {payments.map((payment) => (
        <section key={payment.id} className={styles.receipt}>
          <ReceiptFacts payment={payment} />
          <ProofLinks proofs={payment.proofs} />
          <div {...(attach && { "data-record-focus": "" })}>
            <AttachProof payment={payment} {...upload} />
          </div>
        </section>
      ))}
    </div>
  );
}

function ReceiptFacts({ payment }: { payment: Payment }): ReactElement {
  const facts = [
    [copyPt.receivedIn, formatDateOnlyBR(payment.date)],
    [copyPt.amountInThisInstallment, money(payment.amountCents)],
    ...(payment.originalAmountCents === payment.amountCents
      ? []
      : [[copyPt.beforeRefunds, money(payment.originalAmountCents)]]),
    [
      copyPt.form,
      payment.externalInstallments > 1
        ? `${payment.method} ${payment.externalInstallments}×`
        : payment.method,
    ],
    [copyPt.payer, payment.payerName],
    ...(payment.thirdPartyName ? [[copyPt.pixSentBy, payment.thirdPartyName]] : []),
    [
      copyPt.registeredBy2,
      payment.registeredBy
        ? formatMessage(
            copyPt.formatOn,
            payment.registeredBy,
            formatDateOnlyBR(payment.registeredOn),
          )
        : formatDateOnlyBR(payment.registeredOn),
    ],
  ];
  return (
    <dl className={styles.facts}>
      {facts.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProofLinks({ proofs }: { proofs: Payment["proofs"] }): ReactElement {
  if (proofs.length === 0)
    return <p className="text-caption text-muted-foreground">{copyPt.noProofAttached}</p>;
  return (
    <ul className={styles.proofs}>
      {proofs.map((proof) => (
        <li key={proof.id}>
          <a href={`/api/payment-proofs/${proof.id}`} target="_blank" rel="noreferrer">
            <Download aria-hidden="true" />
            <strong>{proof.fileName}</strong>
            <small>{formatFileSize(proof.byteLength)}</small>
          </a>
        </li>
      ))}
    </ul>
  );
}

function AttachProof({
  payment,
  uploading,
  setUploading,
}: UploadState & { payment: Payment }): ReactElement {
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const utils = trpc.useUtils();
  async function save(): Promise<void> {
    if (!file || uploading) return;
    setUploading(true);
    setError("");
    try {
      await uploadPaymentProof({ id: crypto.randomUUID(), paymentEntryId: payment.id, file });
      await Promise.allSettled([
        utils.finance.installmentPayments.invalidate(),
        utils.finance.installments.invalidate(),
        utils.finance.studentBooks.invalidate(),
        utils.finance.contractInstallments.invalidate(),
        utils.finance.studentPayments.invalidate(),
        utils.finance.studentSummary.invalidate(),
      ]);
      setFile(undefined);
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : copyPt.attachReceiptFailed);
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className={styles.attach}>
      <FileUpload
        compact
        value={file ? [file] : []}
        onValueChange={(files) => {
          setFile(files[0]);
          setError("");
        }}
        onValidationError={setError}
        accept={PAYMENT_PROOF_ACCEPT}
        acceptLabel={copyPt.pdfJpgOrPng}
        maxSize={MAX_PAYMENT_PROOF_BYTES}
        disabled={uploading}
        status={uploading ? "uploading" : "idle"}
        renderTrigger={(picker) => (
          <Button
            variant="secondary"
            size="sm"
            className="justify-self-start"
            disabled={picker.disabled}
            onClick={picker.open}
          >
            <Paperclip aria-hidden="true" />
            {payment.proofs.length > 0 ? copyPt.attachAnotherProof : copyPt.attachProof}
          </Button>
        )}
      />
      {error && <ToastAlert variant="destructive">{error}</ToastAlert>}
      {file && (
        <Button
          size="sm"
          className="justify-self-start"
          loading={uploading}
          onClick={() => void save()}
        >
          {copyPt.saveProof}
        </Button>
      )}
    </div>
  );
}

function ReceiptLoading(): ReactElement {
  return (
    <div className={styles.facts} role="status" aria-label={copyPt.loadingPayments}>
      {Array.from({ length: LOADING_FACTS }, (_slot, index) => (
        <div key={index}>
          <InlineSkeleton className="w-20" />
          <InlineSkeleton className="w-32 max-w-full" />
        </div>
      ))}
    </div>
  );
}
