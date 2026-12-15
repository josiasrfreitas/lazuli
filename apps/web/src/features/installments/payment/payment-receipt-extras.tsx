"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Paperclip, UserRoundPlus, X } from "lucide-react";
import {
  Button,
  cn,
  Field,
  FileUpload,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import {
  MAX_PAYMENT_PROOF_BYTES,
  MAX_THIRD_PARTY_NAME_LENGTH,
  PAYMENT_PROOF_ACCEPT,
} from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { receiptInstallmentCount } from "./draft";
import type { PaymentFormState } from "./logic";
import { isLocked, type PaymentReceipt } from "./payment-lines";
import { PlainButton, Reveal, Tip } from "./payment-parts";
import type { PaymentProofDraft } from "./payment-proof";
import styles from "./payment.module.css";

const USUAL_CARD_TIMES = 12;
type ReceiptProps = { receipt: PaymentReceipt; state: PaymentFormState };

/**
 * Every card receipt says in how many times the bank charged it.
 *
 * Card fee: when its rules are decided, its field goes inside `cardFields`, beside the number of
 * installments, and its value travels in `PaymentOperationInput.receipts[]` beside
 * `externalInstallments`. Nothing else in this form knows about it.
 */
export function CardTerms({ receipt, state }: ReceiptProps): ReactElement {
  const count = Number(receiptInstallmentCount(state.draft, receipt.commandId));
  const last = Math.max(USUAL_CARD_TIMES, Number.isInteger(count) ? count : 1);
  return (
    <div className={styles.card}>
      <div className={styles.cardFields}>
        <div className={styles.timesField}>
          <Field>
            <Label>{copyPt.byCard}</Label>
            <Select
              value={String(count)}
              onValueChange={(value) =>
                state.dispatch({
                  type: "externalInstallments",
                  id: receipt.commandId,
                  value: String(value),
                })
              }
            >
              <SelectTrigger
                size="sm"
                aria-label={copyPt.cardInstallments}
                disabled={isLocked(state)}
              >
                <SelectValue>{() => timesLabel(count, receipt.amountCents)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: last }, (_slot, index) => (
                  <SelectItem key={index} value={String(index + 1)}>
                    {timesLabel(index + 1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>
      <p className={styles.cardNote}>{copyPt.theSchoolReceivesASinglePayment}</p>
    </div>
  );
}

function timesLabel(count: number, totalCents?: number): string {
  if (count <= 1) return copyPt.upfront;
  if (totalCents === undefined) return formatMessage(copyPt.formatPayTimes, count);
  return formatMessage(copyPt.formatPayTimesOf, count, money(Math.floor(totalCents / count)));
}

/** Optional facts about the money that came in: quiet until somebody needs them. */
export function ReceiptExtras({
  receipt,
  state,
  compact = false,
}: ReceiptProps & { compact?: boolean }): ReactElement {
  const id = receipt.commandId;
  const [asked, setAsked] = useState(Boolean(state.draft.thirdPartyNames[id]));
  const pix = state.draft.method === "PIX";
  const proof = state.proofs[id];
  return (
    <div className={cn(styles.extras, compact && styles.extrasCompact)}>
      <div className={styles.extraButtons}>
        {proof?.file ? (
          <AttachedProof receipt={receipt} state={state} file={proof.file} />
        ) : (
          <ProofButton
            label={compact ? null : copyPt.attachProof}
            payer={receipt.payer}
            disabled={isLocked(state)}
            onFile={(file) => state.setProof(id, file)}
            onError={(message) => state.setProofError(id, message)}
          />
        )}
        {pix && (
          <span className={styles.enter}>
            <ThirdPartyToggle
              asked={asked}
              payer={compact ? receipt.payer : null}
              onToggle={() => {
                if (asked) state.dispatch({ type: "thirdPartyName", id, value: "" });
                setAsked(!asked);
              }}
            />
          </span>
        )}
      </div>
      <ProofStatus proof={proof} />
      <Reveal open={pix && asked}>
        <ThirdPartyName receipt={receipt} state={state} />
      </Reveal>
    </div>
  );
}

function ThirdPartyName({ receipt, state }: ReceiptProps): ReactElement {
  const id = receipt.commandId;
  return (
    <div className={styles.thirdParty}>
      <Field>
        <Label>{copyPt.payWhoMadePix}</Label>
        <Input
          name={`third-party-${id}`}
          autoComplete="off"
          size="sm"
          placeholder={copyPt.nameOfThePersonWhoMadeThePix}
          maxLength={MAX_THIRD_PARTY_NAME_LENGTH}
          value={state.draft.thirdPartyNames[id] ?? ""}
          onChange={(event) =>
            state.dispatch({ type: "thirdPartyName", id, value: event.target.value })
          }
        />
      </Field>
    </div>
  );
}

/** With a payer it is the icon of a group heading, so the name goes to the accessible label. */
function ThirdPartyToggle({
  asked,
  payer,
  onToggle,
}: {
  asked: boolean;
  payer: string | null;
  onToggle: () => void;
}): ReactElement {
  const label = asked ? copyPt.payNotThirdParty : copyPt.payThirdParty;
  const icon = asked ? <X aria-hidden /> : <UserRoundPlus aria-hidden />;
  if (!payer)
    return (
      <PlainButton aria-expanded={asked} onClick={onToggle}>
        {icon}
        {label}
      </PlainButton>
    );
  return (
    <Tip label={label}>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-expanded={asked}
        aria-label={`${label}: ${payer}`}
        onClick={onToggle}
      >
        {icon}
      </Button>
    </Tip>
  );
}

/** Opens the file picker and accepts a dropped file; without a label it is only the clip. */
export function ProofButton({
  label,
  payer,
  disabled,
  onFile,
  onError,
}: {
  label: string | null;
  payer: string;
  disabled: boolean;
  onFile: (file: File) => void;
  onError: (message: string) => void;
}): ReactElement {
  return (
    <FileUpload
      compact
      value={[]}
      onValueChange={(files) => {
        if (files[0]) onFile(files[0]);
      }}
      onValidationError={onError}
      accept={PAYMENT_PROOF_ACCEPT}
      acceptLabel="PDF, JPG ou PNG"
      maxSize={MAX_PAYMENT_PROOF_BYTES}
      disabled={disabled}
      renderTrigger={(picker) =>
        label ? (
          <PlainButton disabled={picker.disabled} onClick={picker.open}>
            <Paperclip aria-hidden />
            {label}
          </PlainButton>
        ) : (
          <Tip label={copyPt.attachProof}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={formatMessage(copyPt.formatPayAttachProofOf, payer)}
              disabled={picker.disabled}
              onClick={picker.open}
            >
              <Paperclip aria-hidden />
            </Button>
          </Tip>
        )
      }
    />
  );
}

function AttachedProof({ receipt, state, file }: ReceiptProps & { file: File }): ReactElement {
  return (
    <span className={styles.proof}>
      <Paperclip aria-hidden />
      <span title={file.name}>{file.name}</span>
      <Tip label={copyPt.payRemoveProof}>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={copyPt.payRemoveProof}
          onClick={() => state.setProof(receipt.commandId, undefined)}
        >
          <X aria-hidden />
        </Button>
      </Tip>
    </span>
  );
}

/** What was read from the proof, or why the file was refused. */
function ProofStatus({ proof }: { proof: PaymentProofDraft | undefined }): ReactElement {
  const refused = proof?.error ?? "";
  return (
    <Reveal open={Boolean(proof?.file) || refused !== ""}>
      <p
        role={refused ? "alert" : "status"}
        className={styles.proofStatus}
        data-error={refused ? true : undefined}
      >
        {refused || (proof?.file && readingLabel(proof.fields))}
      </p>
    </Reveal>
  );
}

function readingLabel(fields: PaymentProofDraft["fields"]): string {
  if (!fields) return copyPt.readingReceipts;
  const values = [fields.date, fields.cents && money(fields.cents)].filter(Boolean);
  return values.length > 0
    ? formatMessage(copyPt.formatCheckTheReceiptDetails, values.join(" · "))
    : copyPt.inconclusiveReadingCheckTheFieldsManually;
}
