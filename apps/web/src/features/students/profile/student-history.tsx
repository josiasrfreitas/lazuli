import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { formatClassScheduleType } from "@lazuli/domain";
import { Badge, DataTable, type DataTableColumn } from "@lazuli/ui";
import { formatAttendancePercent, formatDateOnlyBR } from "~/lib/format";
import type { StudentEnrollment } from "./logic";
import { AttendanceHistoryDialog } from "./attendance-history-dialog";
const EXIT_LABELS = {
  COMPLETED: copyPt.completedFeminine,
  DROPPED: copyPt.withdrawal,
  SUSPENDED: copyPt.onHold,
  CORRECTION: copyPt.correction,
};
function historyColumns(today: string, studentId: string): DataTableColumn<StudentEnrollment>[] {
  return [
    {
      id: "class",
      header: "Turma / semestre",
      width: "wide",
      cell: (row) => <HistoryClass row={row} studentId={studentId} />,
    },
    {
      id: "period",
      header: copyPt.period,
      width: "medium",
      cell: (row) => (
        <div className="grid gap-1">
          <span>{formatDateOnlyBR(row.entryDate)}</span>
          <span className="text-caption text-muted-foreground">
            {row.exitDate
              ? formatMessage(copyPt.formatUntil2, formatDateOnlyBR(row.exitDate))
              : copyPt.noOutputSet}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: copyPt.status,
      width: "standard",
      cell: (row) => <Badge variant="neutral">{historyStatus(row, today)}</Badge>,
    },
    {
      id: "attendance",
      header: copyPt.attendance,
      centered: true,
      numeric: true,
      width: "narrow",
      cell: (row) => formatAttendancePercent(row.attendance.percent),
    },
  ];
}
export function EnrollmentHistory({
  rows,
  today,
  studentId,
  studentName,
}: {
  rows: StudentEnrollment[];
  today: string;
  studentId: string;
  studentName: string;
}): ReactElement | null {
  if (rows.length === 0) return null;

  return (
    <section className="grid min-w-0 gap-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-baseline gap-3">
        <div className="mr-auto flex flex-wrap items-baseline gap-3">
          <h2 className="font-display text-xl font-semibold text-heading">
            {copyPt.studentEnrollments}
          </h2>
          <p className="text-caption text-muted-foreground">
            {copyPt.previousEntriesAndScheduledEntries}
          </p>
        </div>
        <AttendanceHistoryDialog
          studentId={studentId}
          studentName={studentName}
          triggerLabel="Ver frequência"
        />
      </div>
      <DataTable
        label={copyPt.studentEnrollmentHistory}
        columns={historyColumns(today, studentId)}
        state={{ kind: "data", rows }}
        onRetry={() => {}}
        empty={{
          title: copyPt.noOtherEnrollments,
          description: copyPt.previousPlatesAndScheduledEntriesAppearHere,
        }}
        errorTitle="Não foi possível carregar o histórico"
      />
    </section>
  );
}

function HistoryClass({
  row,
  studentId,
}: {
  row: StudentEnrollment;
  studentId: string;
}): ReactElement {
  return (
    <div className="grid gap-1">
      <Link
        className="font-medium text-interactive hover:underline"
        href={`/turmas/${row.class.id}?voltar=${encodeURIComponent(`/alunos/${studentId}`)}`}
      >
        {/* The stage follows below, and a class shows its code or its details, never both. */}
        {row.class.scheduleType === "PERSONALIZED"
          ? formatClassScheduleType(row.class.scheduleType)
          : row.class.name}
      </Link>
      <span className="text-caption text-muted-foreground">{row.class.semester}</span>
      {row.class.scheduleType === "PERSONALIZED" ? (
        row.progress.toReversed().map((progress) => (
          <Link
            key={progress.id}
            className="text-caption text-interactive hover:underline"
            href={`/alunos/${studentId}?secao=planejamento&percurso=${progress.id}`}
          >
            {copyPt.planWithSeparator} {progress.stage}
          </Link>
        ))
      ) : (
        <Link
          className="text-caption text-interactive hover:underline"
          href={`/turmas/${row.class.id}?secao=planejamento&voltar=${encodeURIComponent(`/alunos/${studentId}`)}`}
        >
          {copyPt.classPlanning}
        </Link>
      )}
    </div>
  );
}

function historyStatus(row: StudentEnrollment, today: string): string {
  if (row.entryDate > today) return copyPt.scheduledFeminine;
  if (row.exitReason === "TRANSFERRED") {
    // The stage left behind tells how the student went on to the next class.
    const ended = row.progress[0]?.endReason;
    if (ended === "ADVANCED") return copyPt.continuityAdvanced;
    if (ended === "COMPLETED") return copyPt.continuityRepeated;
    return copyPt.continuityChangedClass;
  }
  return row.exitReason ? EXIT_LABELS[row.exitReason] : copyPt.closed;
}
