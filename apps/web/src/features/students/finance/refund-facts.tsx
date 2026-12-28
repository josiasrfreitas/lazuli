"use client";
import type { ReactElement } from "react";
import type { StudentLedger } from "@lazuli/validators";
import copyPt from "../../../i18n/pt";
import type { UndoRefund } from "./charge-statement";
import { useProofUpload, useSendRefundProof } from "./proof-uploads";
import { useLedger } from "./store";
import styles from "./panel.module.css";

type Recorded = StudentLedger["details"]["payments"][string]["returned"][number];

/** How the money went back, with its proof, and the way to take only this refund off. */
export function RefundFacts({
  refund,
  receiptId,
  onUndo,
}: {
  refund: Pick<Recorded, "id"> & Partial<Recorded>;
  receiptId: string;
  onUndo: UndoRefund;
}): ReactElement {
  const { studentId, methods } = useLedger();
  const { id, method, reference, reason, proofs = [] } = refund;
  const upload = useProofUpload(id);
  const send = useSendRefundProof(studentId);
  const way = methods.find(({ code }) => code === method)?.name ?? method;
  const said = [way, reference, reason].filter(Boolean).join(" · ");
  return (
    <>
      <button className={styles.link} onClick={() => onUndo({ id, receiptId })} type="button">
        {copyPt.undo}
      </button>
      {said ? <small>{said}</small> : null}
      {proofs.map((proof) => (
        <a
          className={styles.link}
          href={`/api/payment-reversal-proofs/${proof.id}`}
          key={proof.id}
          rel="noreferrer"
          target="_blank"
        >
          {proof.fileName}
        </a>
      ))}
      {upload && !upload.error ? <span role="status">{copyPt.sendingProof}</span> : null}
      {upload?.error ? (
        <span className={styles.failed} role="alert">
          {upload.error}{" "}
          <button className={styles.link} onClick={() => send(id, upload.file)} type="button">
            {copyPt.trySendingProof}
          </button>
        </span>
      ) : null}
    </>
  );
}
