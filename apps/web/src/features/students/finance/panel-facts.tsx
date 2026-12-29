"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { FileUpload, Input } from "@lazuli/ui";
import {
  MAX_PAYMENT_PROOF_BYTES,
  MAX_THIRD_PARTY_NAME_LENGTH,
  PAYMENT_PROOF_ACCEPT,
} from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { FeeNote } from "../../installments/payment/card-fee-fields";
import { timesLabel } from "../../installments/payment/card-terms";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice, Field, Pick } from "./inputs";
import { proofRead, samePerson, type CardTerms, type ProofRead } from "./payment-facts";
import { useStore } from "./store";
import type { ReceiptForm } from "./use-receipt";
import { countText, isWhole } from "./whole-number";
import styles from "./panel.module.css";

const USUAL_TIMES = 12;
const MAX_TIMES = 99;
/** Room for a wrong one to be seen as it was typed. */
const MAX_TIMES_DIGITS = 4;
const MAX_PCT_LENGTH = 7;
const OTHER = "other";

/** Only for a card: in how many times, and for books the fee, in one line until it has to change. */
export function CardFacts({ form }: { form: ReceiptForm }): ReactElement | null {
  const { card, setFacts } = form;
  const [open, setOpen] = useState(false);
  if (!card) return null;
  const { fee } = card;
  return (
    <div className={styles.enter}>
      <div className={styles.grid}>
        <Times card={card} form={form} />
        {fee && (open || form.noFee || fee.source === "edited") ? (
          <Field label={copyPt.cardFee}>
            {(id) => (
              <span className={styles.percent}>
                <Input
                  autoComplete="off"
                  id={id}
                  inputMode="decimal"
                  invalid={form.noFee && fee.source === "edited"}
                  maxLength={MAX_PCT_LENGTH}
                  onChange={(event) =>
                    setFacts({
                      pct: event.target.value.replace(".", ",").replaceAll(/[^\d,]/gu, ""),
                    })
                  }
                  size="sm"
                  value={fee.text}
                />
                <span aria-hidden="true">%</span>
              </span>
            )}
          </Field>
        ) : null}
      </div>
      {fee ? (
        <>
          {open ? (
            <Choice
              label={copyPt.payFeeBearer}
              onChange={(bearer) => setFacts({ bearer })}
              options={[
                { id: "STUDENT", label: copyPt.student },
                { id: "SCHOOL", label: copyPt.school },
              ]}
              value={fee.bearer}
            />
          ) : null}
          <p className={styles.quiet}>
            <FeeNote amountCents={form.cents ?? 0} fee={fee} />{" "}
            {open ? null : (
              <button className={styles.link} onClick={() => setOpen(true)} type="button">
                {copyPt.ledgerChangeTerms}
              </button>
            )}
          </p>
        </>
      ) : null}
    </div>
  );
}

const isTimes = (text: string): boolean =>
  isWhole(text) && Number(text) >= 1 && Number(text) <= MAX_TIMES;

function Times({ card, form }: { card: CardTerms; form: ReceiptForm }): ReactElement {
  const { times, fee } = card;
  const total = fee?.chargedCents ?? form.cents ?? 0;
  const [other, setOther] = useState(times > USUAL_TIMES);
  const [text, setText] = useState(String(times));
  const wrong = text !== "" && !isTimes(text);
  if (other)
    return (
      <Field
        hint={wrong ? formatMessage(copyPt.ledgerTimesWhole, MAX_TIMES) : timesLabel(times, total)}
        label={copyPt.byCard}
        wrong={wrong}
      >
        {(id) => (
          <Input
            autoComplete="off"
            autoFocus
            id={id}
            inputMode="numeric"
            invalid={wrong}
            // The button of the form reads it: see `dateWaits`.
            data-unsettled={wrong || undefined}
            maxLength={MAX_TIMES_DIGITS}
            onChange={(event) => {
              const next = countText(event.target.value);
              setText(next);
              if (next === "" || isTimes(next)) form.setFacts({ times: Number(next) || 1 });
            }}
            onFocus={(event) => event.target.select()}
            size="sm"
            value={text}
          />
        )}
      </Field>
    );
  return (
    <Field label={copyPt.byCard}>
      {(id) => (
        <Pick
          id={id}
          onChange={(next) => {
            if (next === OTHER) setOther(true);
            else form.setFacts({ times: Number(next) });
          }}
          options={[
            ...Array.from({ length: USUAL_TIMES }, (_time, index) => ({
              id: String(index + 1),
              label: timesLabel(index + 1, total),
            })),
            { id: OTHER, label: copyPt.payOtherTimes },
          ]}
          value={String(times)}
        />
      )}
    </Field>
  );
}

/** Who made the Pix, when it was someone else; the proof may already say it. */
function WhoMadePix({ form }: { form: ReceiptForm }): ReactElement {
  const { facts, setFacts, payerName } = form;
  const { studentName } = useStore();
  const read = facts.proof?.read?.payer;
  const known = [payerName, studentName].some((name) => name && read && samePerson(name, read));
  const stranger = read && !known ? read : null;
  if (facts.thirdParty === null)
    return (
      <button
        className={styles.link}
        onClick={() => setFacts({ thirdParty: stranger ?? "" })}
        type="button"
      >
        {stranger ? formatMessage(copyPt.ledgerWasThisPerson, stranger) : copyPt.ledgerSomeoneElse}
      </button>
    );
  return (
    <div className={styles.enter}>
      <Field label={copyPt.payWhoMadePix}>
        {(id) => (
          <Input
            autoComplete="off"
            autoFocus={!facts.thirdParty}
            id={id}
            maxLength={MAX_THIRD_PARTY_NAME_LENGTH}
            onChange={(event) => setFacts({ thirdParty: event.target.value })}
            size="sm"
            value={facts.thirdParty ?? ""}
          />
        )}
      </Field>
      <button className={styles.link} onClick={() => setFacts({ thirdParty: null })} type="button">
        {copyPt.payNotThirdParty}
      </button>
    </div>
  );
}

/** Quiet until somebody needs them: the proof, and who made the Pix when it was someone else. */
export function MoreFacts({ form }: { form: ReceiptForm }): ReactElement | null {
  if (!form.factsOpen) return null;
  return (
    <div className={styles.facts}>
      {form.editing ? null : <Proof form={form} />}
      {form.byPix ? <WhoMadePix form={form} /> : null}
    </div>
  );
}

export function ProofPicker({
  onFile,
  onError,
}: {
  onFile: (file: File) => void;
  onError: (message: string) => void;
}): ReactElement {
  return (
    <FileUpload
      accept={PAYMENT_PROOF_ACCEPT}
      acceptLabel="PDF, JPG ou PNG"
      compact
      maxSize={MAX_PAYMENT_PROOF_BYTES}
      onValidationError={onError}
      onValueChange={([file]) => {
        if (file) onFile(file);
      }}
      renderTrigger={(picker) => (
        <button
          className={styles.link}
          disabled={picker.disabled}
          onClick={picker.open}
          type="button"
        >
          {copyPt.attachProof}
        </button>
      )}
      value={[]}
    />
  );
}

/** Read in the browser while the person goes on; what it says never replaces what was typed. */
function useProofReading(form: ReceiptForm): void {
  const { proof } = form.facts;
  const { today } = useStore();
  const file = proof && proof.read === undefined ? proof.file : null;
  const done = useRef(form.setRead);
  done.current = form.setRead;
  useEffect(() => {
    if (!file) return;
    const reading = new AbortController();
    const read = async (): Promise<void> => {
      const { readReceipt } = await import("../../installments/payment/read-receipt");
      const fields = await readReceipt(file, reading.signal).catch(() => ({}));
      if (!reading.signal.aborted) done.current(file, proofRead(fields, today));
    };
    void read();
    return () => reading.abort();
  }, [file, today]);
}

function Proof({ form }: { form: ReceiptForm }): ReactElement {
  const { proof } = form.facts;
  useProofReading(form);
  if (!proof?.file)
    return (
      <div>
        <ProofPicker
          onError={(error) => form.setFacts({ proof: { file: null, error } })}
          onFile={form.setProof}
        />
        {proof?.error ? (
          <p className={styles.failed} role="alert">
            {proof.error}
          </p>
        ) : null}
      </div>
    );
  return (
    <div>
      <p className={styles.file}>
        <span title={proof.file.name}>{proof.file.name}</span>
        <button
          className={styles.link}
          onClick={() => form.setFacts({ proof: null })}
          type="button"
        >
          {copyPt.payRemoveProof}
        </button>
      </p>
      <p className={styles.quiet} role="status">
        <ProofSays form={form} />
      </p>
    </div>
  );
}

const isSame = ({ cents, on }: ProofRead, form: ReceiptForm): boolean =>
  (cents === null || cents === form.cents) && (on === null || on === form.on);

function ProofSays({ form }: { form: ReceiptForm }): ReactElement {
  const read = form.facts.proof?.read;
  if (!read) return <>{copyPt.readingReceipts}</>;
  const { cents, on } = read;
  const words = [cents === null ? null : money(cents), on && date(on)].filter(Boolean).join(", ");
  if (!words) return <>{copyPt.inconclusiveReadingCheckTheFieldsManually}</>;
  if (isSame(read, form)) return <>{formatMessage(copyPt.ledgerProofMatches, words)}</>;
  // On the slip of a card the fee may be inside, so the amount is not one to copy.
  const usable = !form.card?.fee;
  return (
    <>
      {formatMessage(copyPt.ledgerProofSays, words)}{" "}
      {usable ? (
        <button className={styles.link} onClick={() => form.fillFrom(read)} type="button">
          {copyPt.use}
        </button>
      ) : null}
    </>
  );
}
