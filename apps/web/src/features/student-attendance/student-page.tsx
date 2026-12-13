"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Alert, Button, ToastAlert } from "@lazuli/ui";
import { StudentAttendanceFrame } from "./student-frame";
import { DeclarationForm } from "./declaration-form";
import { usePublicLink, type PublicLink } from "./public-link";
import { StudentReceipt } from "./receipt";
import styles from "./student-frame.module.css";
export function StudentAttendancePage(): ReactElement {
  const link = usePublicLink();
  return (
    <StudentAttendanceFrame lesson={link.info}>
      <PublicContent link={link} />
    </StudentAttendanceFrame>
  );
}
function PublicContent({ link }: { link: PublicLink }): ReactElement | null {
  if (link.receipt) return <StudentReceipt receipt={link.receipt} />;
  if (!link.loaded || link.pending)
    return (
      <p role="status" className={styles.status}>
        {copyPt.openingYourLesson}
      </p>
    );
  if (!link.token) return <Alert>{copyPt.readQrCodeDesignedRoomOrAttendanceTeacherShared}</Alert>;
  if (link.invalid)
    return (
      <ToastAlert variant="destructive">
        {copyPt.linkIncompleteOrInvalidAskTeacherNewAccess}
      </ToastAlert>
    );
  if (link.error)
    return (
      <div className="grid gap-4">
        <ToastAlert variant="destructive">{link.error.message}</ToastAlert>
        <Button variant="secondary" onClick={link.retry}>
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  return link.info ? (
    <DeclarationForm key={link.token} token={link.token} info={link.info} />
  ) : null;
}
