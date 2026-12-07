import type { ReactElement } from "react";
import { Check } from "lucide-react";
import type { Receipt } from "./public-link";
import { attendanceTime } from "./location";
import styles from "./student-frame.module.css";

export function StudentReceipt({ receipt }: { receipt: Receipt }): ReactElement {
  return (
    <div role="status" className={styles.receipt}>
      <span className={styles.receiptIcon} aria-hidden="true">
        <Check />
      </span>
      <h2 className={styles.receiptTitle}>Presença enviada</h2>
      <p className={styles.receiptName}>{receipt.name}</p>
      <p className={styles.receiptNote}>
        Recebida às {attendanceTime(receipt.submittedAt)}. O docente revisará a chamada. Para
        qualquer ajuste, fale com ele.
      </p>
    </div>
  );
}
