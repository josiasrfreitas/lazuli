"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { Hand, Link2, QrCode, RotateCcw, Search, UserCheck } from "lucide-react";
import { Button, Input } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { formatAttendancePercent } from "~/lib/format";
import { QuickOccurrenceButton } from "~/features/pedagogical-follow-up/quick-occurrence";
import type { AttendanceOccurrenceContext, AttendanceRate, ReviewRow } from "./attendance-review";
import { attendanceTime } from "./location";
import styles from "./attendance-review.module.css";

const LOW_RATE = 0.75;
const WATCH_RATE = 0.85;

export function RosterToolbar({
  search,
  setSearch,
  allPresent,
  dirty,
  blocked,
  readOnly,
  onMarkAll,
  onReset,
}: {
  /** `null` hides the filter for short rosters. */
  search: string | null;
  setSearch: (value: string) => void;
  allPresent: boolean;
  dirty: boolean;
  blocked: boolean;
  readOnly: boolean;
  onMarkAll: () => void;
  onReset: () => void;
}): ReactJSX.Element {
  return (
    <div className={styles.toolbar}>
      {search !== null && (
        <div className={styles.search}>
          <Input
            type="search"
            size="compact-responsive"
            placeholder={copyPt.searchStudents}
            aria-label={copyPt.searchStudentOnAttendance}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              // Enter in the search box must never confirm the attendance.
              if (event.key === "Enter") event.preventDefault();
            }}
            leadingIcon={<Search aria-hidden="true" />}
          />
        </div>
      )}
      {!readOnly && (
        <Button
          type="button"
          variant="secondary"
          size="compact-responsive"
          disabled={blocked || allPresent}
          onClick={onMarkAll}
        >
          <UserCheck aria-hidden="true" />
          {copyPt.markAllPresent}
        </Button>
      )}
      {dirty && (
        <Button
          type="button"
          variant="ghost"
          size="compact-responsive"
          disabled={blocked}
          onClick={onReset}
        >
          <RotateCcw aria-hidden="true" />
          {copyPt.undo}
        </Button>
      )}
    </div>
  );
}

export function AttendanceRoster({
  rows,
  visible,
  confirmed,
  blocked,
  rates,
  occurrence,
  onMark,
}: {
  rows: ReviewRow[];
  visible: ReviewRow[];
  confirmed: boolean;
  blocked: boolean;
  rates: ReadonlyMap<string, AttendanceRate> | undefined;
  occurrence: AttendanceOccurrenceContext | undefined;
  onMark: (enrollmentId: string, present: boolean) => void;
}): ReactJSX.Element {
  if (visible.length === 0)
    return (
      <p className={`${styles.roster} ${styles.empty}`}>
        {rows.length > 0
          ? copyPt.noStudentByThatName
          : copyPt.thereAreNoStudentsScheduledForThisLesson}
      </p>
    );
  return (
    <ul className={styles.roster} aria-label={copyPt.studentsInTheLesson}>
      {visible.map((row) => (
        <RosterRow
          key={row.enrollmentId}
          row={row}
          confirmed={confirmed}
          blocked={blocked}
          rate={rates?.get(row.enrollmentId)}
          occurrence={occurrence}
          onMark={onMark}
        />
      ))}
    </ul>
  );
}

function RosterRow({
  row,
  confirmed,
  blocked,
  rate,
  occurrence,
  onMark,
}: {
  row: ReviewRow;
  confirmed: boolean;
  blocked: boolean;
  rate: AttendanceRate | undefined;
  occurrence: AttendanceOccurrenceContext | undefined;
  onMark: (enrollmentId: string, present: boolean) => void;
}): ReactJSX.Element {
  const nameId = `attendance-name-${row.enrollmentId}`;
  return (
    <li className={styles.person} data-mark={row.mark}>
      <StudentAvatar name={row.name} colorKey={row.studentId} size="md" />
      <div className={styles.identity}>
        <span id={nameId} className={styles.name}>
          {row.name}
        </span>
        <span className={styles.meta}>
          <RowEvidence row={row} confirmed={confirmed} />
          <RowRate rate={rate} />
        </span>
      </div>
      <div className={styles.actions}>
        {occurrence && (
          <QuickOccurrenceButton
            student={{ id: row.studentId, name: row.name }}
            lesson={occurrence.lesson}
            roster={occurrence.roster}
          />
        )}
        <MarkControl row={row} labelledBy={nameId} blocked={blocked} onMark={onMark} />
      </div>
    </li>
  );
}

function MarkControl({
  row,
  labelledBy,
  blocked,
  onMark,
}: {
  row: ReviewRow;
  labelledBy: string;
  blocked: boolean;
  onMark: (enrollmentId: string, present: boolean) => void;
}): ReactJSX.Element {
  return (
    <div className={styles.marks} role="group" aria-labelledby={labelledBy}>
      <button
        type="button"
        className={styles.mark}
        data-value="present"
        aria-pressed={row.mark === "present"}
        aria-label={`Presente: ${row.name}`}
        title={copyPt.present}
        disabled={blocked}
        onClick={() => onMark(row.enrollmentId, true)}
      >
        {copyPt.p}
      </button>
      <button
        type="button"
        className={styles.mark}
        data-value="absent"
        aria-pressed={row.mark === "absent"}
        aria-label={`Falta: ${row.name}`}
        title={copyPt.absence}
        disabled={blocked}
        onClick={() => onMark(row.enrollmentId, false)}
      >
        {copyPt.f}
      </button>
    </div>
  );
}

function RowEvidence({
  row,
  confirmed,
}: {
  row: ReviewRow;
  confirmed: boolean;
}): ReactJSX.Element | null {
  if (row.manual)
    return (
      <span className={styles.evidence} data-kind="manual">
        <Hand aria-hidden="true" />
        {copyPt.markedByYou}
      </span>
    );
  if (row.declaration) {
    const online = row.declaration.format === "ONLINE";
    const Icon = online ? Link2 : QrCode;
    return (
      <span className={styles.evidence} data-kind="declared">
        <Icon aria-hidden="true" />
        {online ? "Link" : "QR Code"} · {attendanceTime(row.declaration.submittedAt)}
      </span>
    );
  }
  if (confirmed && row.stage) return <span className={styles.evidence}>{row.stage}</span>;
  return null;
}

function RowRate({ rate }: { rate: AttendanceRate | undefined }): ReactJSX.Element | null {
  if (!rate || rate.percent === null) return null;
  let tone = "default";
  if (rate.flagged || rate.percent < LOW_RATE) tone = "absent";
  else if (rate.percent < WATCH_RATE) tone = "warning";
  return (
    <span
      className={styles.rate}
      data-tone={tone}
      title={copyPt.attendanceInTheSemesterUntilLastConfirmedAttendance}
    >
      {copyPt.att} {formatAttendancePercent(rate.percent)}
    </span>
  );
}
