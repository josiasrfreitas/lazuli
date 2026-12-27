"use client";
import Link from "next/link";
import { useState, type ReactElement } from "react";
import type { StudentLedger } from "@lazuli/validators";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ProofPicker } from "./panel-facts";
import { useProofUpload, useSendProof } from "./proof-uploads";
import { useLedger } from "./store";
import styles from "./panel.module.css";

type Payment = StudentLedger["details"]["payments"][string];

/** What is known of a payment besides the money: its proofs, who made it and the card fee. */
export function ReceiptProofs({ payment }: { payment: Payment }): ReactElement {
  const { studentId } = useLedger();
  const upload = useProofUpload(payment.id);
  const send = useSendProof(studentId);
  const [refused, setRefused] = useState<string | null>(null);
  const { proofs, thirdPartyName, cardFeeCents, registeredIn } = payment;
  const error = upload?.error ?? refused;
  return (
    <div className={styles.proofs}>
      {registeredIn ? (
        <span>
          {copyPt.ledgerRegisteredIn}{" "}
          <Link className={styles.link} href={`/alunos/${registeredIn.studentId}?secao=financeiro`}>
            {registeredIn.studentName}
          </Link>
        </span>
      ) : null}
      {thirdPartyName ? <span>{formatMessage(copyPt.ledgerPixBy, thirdPartyName)}</span> : null}
      {cardFeeCents > 0 ? (
        <span>{formatMessage(copyPt.ledgerCardFeeOf, money(cardFeeCents))}</span>
      ) : null}
      {proofs.map(({ id, fileName }) => (
        <a
          className={styles.link}
          href={`/api/payment-proofs/${id}`}
          key={id}
          rel="noreferrer"
          target="_blank"
        >
          {fileName}
        </a>
      ))}
      {upload && !upload.error ? (
        <span role="status">{copyPt.sendingProof}</span>
      ) : upload ? null : (
        <ProofPicker
          onError={setRefused}
          onFile={(file) => {
            setRefused(null);
            send(payment.id, file);
          }}
        />
      )}
      {error ? (
        <p className={styles.failed} role="alert">
          {error}{" "}
          {upload ? (
            <button
              className={styles.link}
              onClick={() => send(payment.id, upload.file)}
              type="button"
            >
              {copyPt.trySendingProof}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
