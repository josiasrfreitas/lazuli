"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { QrCode } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { AttendanceSharePanel } from "./share-panel";
import { attendanceTime } from "./location";
import type { AttendanceStatus } from "./staff-section";
import styles from "./teacher-page.module.css";

/**
 * Phone version of the QR sharing: one compact row in the flow of the roster, with the full
 * panel in a dialog the teacher can hold up to the class.
 */
export function AttendanceShareCard({
  sessionId,
  status,
  disabled,
}: {
  sessionId: string;
  status: AttendanceStatus;
  disabled: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const active = status.windows.find((row) => row.active);
  let description = copyPt.theStudentsConfirmItOnThePhone;
  if (active)
    description = formatMessage(
      copyPt.formatAcceptingPaymentsUntil,
      attendanceTime(active.expiresAt),
    );
  else if (status.restriction) description = status.restriction;
  const count = status.declarations.length;
  return (
    <>
      <div className={styles.card} data-active={Boolean(active)}>
        <span className={styles.cardIcon} aria-hidden="true">
          <QrCode className="size-5" />
        </span>
        <div className={styles.cardText}>
          <span className={styles.cardTitle}>
            {copyPt.calledByQrCode}
            {count > 0 &&
              ` · ${count} ${count === 1 ? copyPt.confirmation2 : copyPt.confirmations}`}
          </span>
          <span className={styles.cardStatus}>{description}</span>
        </div>
        <Button
          variant={active ? "primary" : "secondary"}
          size="compact-responsive"
          disabled={disabled || (!active && Boolean(status.restriction))}
          onClick={() => setOpen(true)}
        >
          {active ? copyPt.show : copyPt.open}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{copyPt.calledByQrCode}</DialogTitle>
              <DialogDescription>
                {copyPt.showCodeClassOrCopyLinkAsPresentAttendance}
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <AttendanceSharePanel
                sessionId={sessionId}
                status={status}
                disabled={disabled}
                embedded
              />
            </DialogBody>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </>
  );
}
