"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { Check, ClipboardCheck, NotebookText } from "lucide-react";
import { Button, ToastAlert } from "@lazuli/ui";
import type { Tally } from "./attendance-review";
import styles from "./attendance-review.module.css";

/** Sticky bar with the live count and the single primary action of the screen. */
export function AttendanceCommitBar({
  tally,
  confirmed,
  dirty,
  saving,
  blocked,
  restriction,
}: {
  tally: Tally;
  confirmed: boolean;
  dirty: boolean;
  saving: boolean;
  blocked: boolean;
  restriction: string | null;
}): ReactJSX.Element {
  const absent = tally.absent + tally.pending;
  return (
    <div className={styles.commit}>
      <div className={styles.commitStatus} aria-live="polite">
        <span className={styles.commitCount}>
          {tally.present} {tally.present === 1 ? "presente" : "presentes"} · {absent}{" "}
          {absent === 1 ? "falta" : "faltas"}
        </span>
        <CommitMessage tally={tally} confirmed={confirmed} dirty={dirty} />
      </div>
      {!restriction && (!confirmed || dirty) && (
        <Button type="submit" className="shrink-0" disabled={blocked || tally.total === 0}>
          <ClipboardCheck aria-hidden="true" />
          {saveLabel(saving, confirmed)}
        </Button>
      )}
    </div>
  );
}

function CommitMessage({
  tally,
  confirmed,
  dirty,
}: {
  tally: Tally;
  confirmed: boolean;
  dirty: boolean;
}): ReactJSX.Element {
  if (confirmed && !dirty)
    return (
      <span className={`${styles.commitMessage} ${styles.saved}`}>
        <Check aria-hidden="true" /> {copyPt.registeredAttendance}
      </span>
    );
  if (confirmed)
    return <span className={styles.commitMessage}>{copyPt.saveToRecordTheSettings}</span>;
  if (tally.pending > 0)
    return (
      <span className={styles.commitMessage}>
        {tally.pending} {copyPt.withoutMarking} {tally.pending === 1 ? "conta" : "contam"}{" "}
        {copyPt.asAbsent}
      </span>
    );
  return <span className={styles.commitMessage}>{copyPt.confirmingEndsQrCodeLinkLesson}</span>;
}

function saveLabel(saving: boolean, confirmed: boolean): string {
  if (saving) return copyPt.savingEllipsis;
  return confirmed ? copyPt.saveSettings : copyPt.confirmAttendance;
}

export function ReviewFeedback({
  error,
  refreshing,
  onRefresh,
}: {
  error: { message: string; conflict: boolean } | null;
  refreshing: boolean;
  onRefresh: (() => void) | undefined;
}): ReactJSX.Element | null {
  if (!error) return null;
  return (
    <ToastAlert variant="destructive">
      {error.message}
      {error.conflict && onRefresh && (
        <Button type="button" variant="ghost" size="sm" disabled={refreshing} onClick={onRefresh}>
          {copyPt.updateList}
        </Button>
      )}
    </ToastAlert>
  );
}

/** Secondary action: the lesson record (content and homework) lives beside the attendance. */
export function RecordAction({
  recorded,
  locked,
  onRecord,
}: {
  recorded: boolean;
  locked: boolean;
  onRecord: () => void;
}): ReactJSX.Element {
  return (
    <Button
      type="button"
      variant="secondary"
      size="compact-responsive"
      className="w-full"
      disabled={locked}
      title={locked ? copyPt.saveAttendanceSettingsBeforeRegisteringTheLesson : undefined}
      onClick={onRecord}
    >
      <NotebookText aria-hidden="true" />
      {recorded ? copyPt.correctLessonRecord : copyPt.registeringContentsOfTheLesson}
    </Button>
  );
}
