"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { RouterInputs } from "@lazuli/api";
import { Alert } from "@lazuli/ui";
import type { ClassRecord } from "~/features/class-records/shared";
import type {
  QuickOccurrenceLesson,
  QuickOccurrenceStudent,
} from "~/features/pedagogical-follow-up/quick-occurrence";
import type { AttendanceStatus } from "./staff-section";
import { AttendanceRoster, RosterToolbar } from "./attendance-roster";
import { AttendanceCommitBar, RecordAction, ReviewFeedback } from "./attendance-commit";
import { ATTENDANCE_SEARCH_THRESHOLD, rosterSearchKey } from "./roster-search";
import styles from "./attendance-review.module.css";

export type AttendanceReviewData = {
  session: { id: string };
  attendanceOnly: boolean;
  version: number;
  attendanceStamp: string | null;
  restriction: string | null;
  snapshot: {
    entries: Pick<
      ClassRecord["snapshot"]["entries"][number],
      "enrollmentId" | "studentId" | "name" | "stage" | "status"
    >[];
  };
};
export type AttendanceReviewStatus = Pick<
  AttendanceStatus,
  "declarations" | "confirmationRestriction"
>;
export type AttendanceReviewInput = RouterInputs["studentAttendance"]["confirm"];
export type AttendanceRate = { percent: number | null; flagged: boolean };
export type AttendanceOccurrenceContext = {
  lesson: QuickOccurrenceLesson;
  roster: QuickOccurrenceStudent[];
};

type ReviewProps = {
  data: AttendanceReviewData;
  status: AttendanceReviewStatus;
  statusFailed?: boolean;
  saving?: boolean;
  saved?: boolean;
  refreshing?: boolean;
  error?: { message: string; conflict: boolean } | null;
  onConfirm: (input: AttendanceReviewInput) => void;
  onChange?: () => void;
  onRefresh?: () => void;
  /** Panel for the QR code and link: a compact card on phones, a side column on desktop. */
  sharing: ReactNode;
  /** Semester attendance by enrollment, when the caller can read it. */
  rates?: ReadonlyMap<string, AttendanceRate> | undefined;
  /** Enables the per-student quick occurrence action. */
  occurrence?: AttendanceOccurrenceContext | undefined;
  /** Opens the lesson record (content, homework). Locked while marks are unsaved. */
  onRecord?: (() => void) | undefined;
};
/** `pending` rows have no student declaration and no mark from the teacher yet. */
export type ReviewMark = "present" | "absent" | "pending";
export type ReviewRow = AttendanceReviewData["snapshot"]["entries"][number] & {
  declaration: AttendanceReviewStatus["declarations"][number] | undefined;
  present: boolean;
  manual: boolean;
  mark: ReviewMark;
};
export type Overrides = Record<string, boolean>;
export type Tally = { present: number; absent: number; pending: number; total: number };

export function AttendanceReview(props: ReviewProps): ReactJSX.Element {
  const review = useAttendanceReview(props);
  const { status, rows, tally, dirty, blocked, confirmed } = review;
  const saving = props.saving ?? false;
  const record = recordAction(props, { dirty, saving });
  const aside = Boolean(props.sharing) || Boolean(record);
  return (
    <div className={styles.layout} data-aside={aside}>
      <TallySummary tally={tally} confirmed={confirmed} />
      {aside && (
        <aside className={styles.sharing} aria-label={copyPt.calledByQrCodeAndLessonRecord}>
          {props.sharing}
          {record}
        </aside>
      )}
      <form
        className={styles.form}
        aria-label={copyPt.lessonAttendance}
        noValidate
        onSubmit={review.submit}
      >
        {status.confirmationRestriction && <Alert>{status.confirmationRestriction}</Alert>}
        {rows.length > 0 && (
          <RosterToolbar
            search={rows.length > ATTENDANCE_SEARCH_THRESHOLD ? review.search : null}
            setSearch={review.setSearch}
            allPresent={tally.present === tally.total}
            dirty={dirty}
            blocked={blocked}
            readOnly={Boolean(status.confirmationRestriction)}
            onMarkAll={review.markAll}
            onReset={review.reset}
          />
        )}
        <AttendanceRoster
          rows={rows}
          visible={review.visible}
          confirmed={confirmed}
          blocked={blocked}
          rates={props.rates}
          occurrence={props.occurrence}
          onMark={review.mark}
        />
        <ReviewFeedback
          error={props.error ?? null}
          refreshing={Boolean(props.refreshing)}
          onRefresh={props.onRefresh}
        />
        <AttendanceCommitBar
          tally={tally}
          confirmed={confirmed}
          dirty={dirty}
          saving={saving}
          blocked={blocked}
          restriction={status.confirmationRestriction}
        />
      </form>
    </div>
  );
}

function useAttendanceReview(props: ReviewProps): {
  status: AttendanceReviewStatus;
  rows: ReviewRow[];
  visible: ReviewRow[];
  tally: Tally;
  dirty: boolean;
  blocked: boolean;
  confirmed: boolean;
  search: string;
  setSearch: (value: string) => void;
  mark: (enrollmentId: string, present: boolean) => void;
  markAll: () => void;
  reset: () => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
} {
  const { data, status } = props;
  const confirmed = data.attendanceOnly || data.version > 0;
  const [overrides, setOverrides] = useState<Overrides>({});
  const [search, setSearch] = useState("");
  const dirty = Object.keys(overrides).length > 0;
  useDirtyBeforeUnload(dirty, props.saved ?? false);
  const rows = buildReviewRows({ data, status, overrides, confirmed });
  const key = rosterSearchKey(search);
  const visible = key ? rows.filter((row) => rosterSearchKey(row.name).includes(key)) : rows;
  const blocked = isBlocked(props);
  function change(apply: (current: Overrides) => Overrides): void {
    props.onChange?.();
    setOverrides(apply);
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    // Dialogs opened from a row (occurrences) are portaled, yet React still bubbles their
    // submit through this form. Only this form's own submission confirms the attendance.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (blocked || rows.length === 0 || (confirmed && !dirty)) return;
    props.onConfirm(reviewInput(data, { status, rows }));
  }
  return {
    status,
    rows,
    visible,
    tally: countMarks(rows),
    dirty,
    blocked,
    confirmed,
    search,
    setSearch,
    mark: (enrollmentId, present) => change((current) => ({ ...current, [enrollmentId]: present })),
    markAll: () =>
      change((current) => ({
        ...current,
        ...Object.fromEntries(rows.map((row) => [row.enrollmentId, true])),
      })),
    reset: () => change(() => ({})),
    submit,
  };
}

function isBlocked(props: ReviewProps): boolean {
  return (
    Boolean(props.status.confirmationRestriction) ||
    Boolean(props.statusFailed) ||
    Boolean(props.saving) ||
    Boolean(props.refreshing)
  );
}

function recordAction(
  props: ReviewProps,
  { dirty, saving }: { dirty: boolean; saving: boolean },
): ReactJSX.Element | null {
  if (!props.onRecord || props.data.restriction) return null;
  return (
    <RecordAction
      recorded={props.data.version > 0}
      locked={dirty || saving}
      onRecord={props.onRecord}
    />
  );
}

function TallySummary({
  tally,
  confirmed,
}: {
  tally: Tally;
  confirmed: boolean;
}): ReactJSX.Element {
  return (
    <dl className={styles.summary} aria-label={copyPt.attendanceSummary} aria-live="polite">
      <TallyFigure tone="present" value={tally.present} label={copyPt.present2} />
      <TallyFigure tone="absent" value={tally.absent} label={copyPt.absences} />
      {confirmed ? (
        <TallyFigure tone="default" value={tally.total} label={copyPt.inClass2} />
      ) : (
        <TallyFigure tone="pending" value={tally.pending} label={copyPt.noMarking} />
      )}
    </dl>
  );
}

function TallyFigure({
  tone,
  value,
  label,
}: {
  tone: "present" | "absent" | "pending" | "default";
  value: number;
  label: string;
}): ReactJSX.Element {
  return (
    <div className={styles.tally} data-tone={tone}>
      <dd className={styles.tallyValue}>{value}</dd>
      <dt className={styles.tallyLabel}>{label}</dt>
    </div>
  );
}

function useDirtyBeforeUnload(dirty: boolean, saved: boolean): void {
  useEffect(() => {
    if (!dirty || saved) return;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saved]);
}

export function buildReviewRows({
  data,
  status,
  overrides,
  confirmed,
}: {
  data: AttendanceReviewData;
  status: AttendanceReviewStatus;
  overrides: Overrides;
  confirmed: boolean;
}): ReviewRow[] {
  return data.snapshot.entries.map((row) => {
    const declaration = status.declarations.find((item) => item.enrollmentId === row.enrollmentId);
    const override = overrides[row.enrollmentId];
    const present = override ?? (confirmed ? row.status === "PRESENT" : Boolean(declaration));
    const pending = !confirmed && override === undefined && !declaration;
    return {
      ...row,
      declaration,
      present,
      manual: override !== undefined,
      mark: reviewMark({ pending, present }),
    };
  });
}

function reviewMark({ pending, present }: { pending: boolean; present: boolean }): ReviewMark {
  if (pending) return "pending";
  return present ? "present" : "absent";
}

export function countMarks(rows: readonly ReviewRow[]): Tally {
  const tally: Tally = { present: 0, absent: 0, pending: 0, total: rows.length };
  for (const row of rows) tally[row.mark] += 1;
  return tally;
}

function reviewInput(
  data: AttendanceReviewData,
  { status, rows }: { status: AttendanceReviewStatus; rows: readonly ReviewRow[] },
): AttendanceReviewInput {
  return {
    sessionId: data.session.id,
    attendanceStamp: data.attendanceStamp,
    declarationIds: status.declarations.map((row) => row.id),
    rows: rows.map((row) => ({
      enrollmentId: row.enrollmentId,
      status: row.present ? "PRESENT" : "ABSENT",
    })),
  };
}
