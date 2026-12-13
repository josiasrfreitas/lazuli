import copyPt from "../../i18n/pt";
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
      <h2 className={styles.receiptTitle}>{copyPt.sentAttendance}</h2>
      <p className={styles.receiptName}>{receipt.name}</p>
      <p className={styles.receiptNote}>
        {copyPt.receivedAt} {attendanceTime(receipt.submittedAt)}
        {copyPt.theTeacherWillReviewAttendanceContactThemIfAnything}
      </p>
    </div>
  );
}
