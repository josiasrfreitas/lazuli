"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX, ReactNode } from "react";
import { useMemo, useState } from "react";
import { trpc } from "~/lib/trpc";
import { TeacherPage, TeacherQueryState } from "~/features/teacher-workspace/shared";
import { ClassRecordDialog } from "~/features/class-records/class-record-dialog";
import type { ClassRecord } from "~/features/class-records/shared";
import { AttendanceSharePanel } from "./share-panel";
import { AttendanceShareCard } from "./share-card";
import type { AttendanceStatus } from "./staff-section";
import {
  AttendanceReview,
  type AttendanceOccurrenceContext,
  type AttendanceRate,
  type AttendanceReviewInput,
} from "./attendance-review";
import { lessonDateLabel } from "./lesson-label";
import { useDocumentVisible, useMediaQuery } from "./use-media-query";

const STATUS_POLL_MS = 3000;
const WIDE_LAYOUT = "(min-width: 1024px)";

function sessionHeader(session: ClassRecord["session"] | undefined): {
  title: string;
  description: string | undefined;
  back: string;
} {
  if (!session)
    return { title: copyPt.attendance2, description: undefined, back: "/professor/agenda" };
  return {
    title: session.className,
    description: sessionDescription(session),
    back: `/professor/agenda?dia=${session.date}`,
  };
}

function sessionDescription(session: ClassRecord["session"]): string {
  const format = session.format === "ONLINE" ? copyPt.online : copyPt.inPerson;
  return formatMessage(
    copyPt.formatAttendance,
    lessonDateLabel(session.date),
    session.startTime,
    session.endTime,
    format,
  );
}

export function TeacherAttendancePage({ sessionId }: { sessionId: string }): ReactJSX.Element {
  const visible = useDocumentVisible();
  const detail = trpc.classRecords.detail.useQuery({ sessionId }, { retry: false });
  const status = trpc.studentAttendance.status.useQuery(
    { sessionId },
    { refetchInterval: visible ? STATUS_POLL_MS : false, retry: false },
  );
  const [record, setRecord] = useState(false);
  const data = detail.data;
  const session = data?.session;
  return (
    <TeacherPage {...sessionHeader(session)}>
      <TeacherQueryState
        label={copyPt.loadingAttendance}
        pending={detail.isPending || status.isPending}
        error={detail.error ?? status.error}
        retry={() => {
          void detail.refetch();
          void status.refetch();
        }}
      />
      {data && status.data && (
        <LiveAttendanceReview
          key={`${sessionId}:${data.attendanceStamp}:${data.version}`}
          data={data}
          status={status.data}
          statusFailed={status.isError}
          onRecord={() => setRecord(true)}
        />
      )}
      {record && (
        <ClassRecordDialog id={sessionId} initialEditing onClose={() => setRecord(false)} />
      )}
    </TeacherPage>
  );
}

function LiveAttendanceReview({
  data,
  status,
  statusFailed,
  onRecord,
}: {
  data: ClassRecord;
  status: AttendanceStatus;
  statusFailed: boolean;
  onRecord: () => void;
}): ReactJSX.Element {
  const sessionId = data.session.id;
  const state = useLiveAttendanceState(sessionId);
  const wide = useMediaQuery(WIDE_LAYOUT);
  const rates = useSessionRates(sessionId);
  const occurrence = useMemo<AttendanceOccurrenceContext>(
    () => ({
      lesson: {
        classSessionId: sessionId,
        label: `${data.session.className} · ${lessonDateLabel(data.session.date)} · ${data.session.startTime}`,
      },
      roster: data.snapshot.entries.map((row) => ({ id: row.studentId, name: row.name })),
    }),
    [sessionId, data.session, data.snapshot.entries],
  );
  const sharingDisabled = state.saving || statusFailed;
  // After confirmation the QR can no longer open; the panel would only repeat that.
  const sharingClosed =
    (data.attendanceOnly || data.version > 0) && !status.windows.some((row) => row.active);
  let sharing: ReactNode = null;
  if (!sharingClosed)
    sharing = wide ? (
      <AttendanceSharePanel sessionId={sessionId} status={status} disabled={sharingDisabled} />
    ) : (
      <AttendanceShareCard sessionId={sessionId} status={status} disabled={sharingDisabled} />
    );
  return (
    <AttendanceReview
      data={data}
      status={status}
      statusFailed={statusFailed}
      {...state}
      rates={rates}
      occurrence={occurrence}
      onRecord={onRecord}
      sharing={sharing}
    />
  );
}

function useSessionRates(sessionId: string): ReadonlyMap<string, AttendanceRate> | undefined {
  const query = trpc.attendance.sessionRates.useQuery(
    { sessionId },
    { retry: false, staleTime: 60_000 },
  );
  return useMemo(
    () =>
      query.data
        ? new Map(
            query.data.map((row) => [
              row.enrollmentId,
              { percent: row.percent, flagged: row.flagged },
            ]),
          )
        : undefined,
    [query.data],
  );
}

type LiveState = {
  saving: boolean;
  saved: boolean;
  refreshing: boolean;
  error: { message: string; conflict: boolean } | null;
  onConfirm: (input: AttendanceReviewInput) => void;
  onChange: () => void;
  onRefresh: () => void;
};

function useLiveAttendanceState(sessionId: string): LiveState {
  const [refreshing, setRefreshing] = useState(false);
  const utils = trpc.useUtils();
  const save = trpc.studentAttendance.confirm.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.classRecords.invalidate(),
        utils.studentAttendance.invalidate(),
        utils.attendance.invalidate(),
        utils.teacherWorkspace.invalidate(),
        utils.students.invalidate(),
        utils.classes.invalidate(),
        utils.activity.invalidate(),
      ]);
    },
    onError: () => {
      void utils.studentAttendance.status.invalidate({ sessionId });
    },
  });
  async function refresh(): Promise<void> {
    setRefreshing(true);
    try {
      await Promise.all([
        utils.classRecords.detail.invalidate({ sessionId }),
        utils.studentAttendance.status.invalidate({ sessionId }),
      ]);
      save.reset();
    } finally {
      setRefreshing(false);
    }
  }
  return {
    saving: save.isPending,
    saved: save.isSuccess,
    refreshing,
    error: save.error
      ? { message: save.error.message, conflict: save.error.data?.code === "CONFLICT" }
      : null,
    onConfirm: (input) => save.mutate(input),
    onChange: () => save.reset(),
    onRefresh: () => void refresh(),
  };
}
