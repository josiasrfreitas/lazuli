import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ClassRecordTrigger } from "~/features/class-records/class-record-trigger";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, type DataTableColumn } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";

export type AttendanceHistory = RouterOutputs["students"]["attendanceHistory"];
type AttendanceRow = AttendanceHistory["rows"][number];
const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
const STATUS = {
  PRESENT: { label: copyPt.attendance3, variant: "success" },
  ABSENT: { label: copyPt.absence, variant: "warning" },
  PENDING: { label: copyPt.pendingAttendance, variant: "neutral" },
  CANCELLED: { label: copyPt.lessonCancelled, variant: "neutral" },
} as const;

export const attendanceHistoryColumns: DataTableColumn<AttendanceRow>[] = [
  {
    id: "date",
    header: copyPt.date,
    width: "standard",
    cell: (row) => (
      <ClassRecordTrigger
        sessionId={row.sessionId}
        label={formatMessage(copyPt.formatViewLessonFor, formatDateOnlyBR(row.date), row.className)}
      >
        {formatDateOnlyBR(row.date)}
      </ClassRecordTrigger>
    ),
  },
  {
    id: "weekday",
    header: copyPt.day,
    width: "narrow",
    cell: (row) => (
      <span className="text-caption text-muted-foreground">
        {WEEKDAY.format(new Date(row.date))}
      </span>
    ),
  },
  {
    id: "time",
    header: copyPt.timeSlot2,
    width: "standard",
    cell: (row) => (
      <span className="whitespace-nowrap font-numeric text-caption tabular-nums">
        {row.startTime}–{row.endTime}
      </span>
    ),
  },
  {
    id: "class",
    header: copyPt.class,
    width: "standard",
    cell: (row) => <span className="font-medium">{row.className}</span>,
  },
  {
    id: "semester",
    header: copyPt.semester,
    width: "narrow",
    cell: (row) => <span className="text-caption text-muted-foreground">{row.semester}</span>,
  },
  {
    id: "status",
    header: copyPt.attendance3,
    width: "medium",
    cell: (row) => (
      <Badge variant={STATUS[row.status].variant}>
        {row.status === "PENDING" && row.confirmed ? copyPt.noLog : STATUS[row.status].label}
      </Badge>
    ),
  },
  {
    id: "compensation",
    header: copyPt.makeupLesson,
    width: "standard",
    cell: (row) =>
      row.compensatedMinutes > 0 ? (
        <span className="text-caption font-medium text-success">
          {row.compensatedMinutes === row.minutes
            ? formatMessage(copyPt.formatMadeUpMin, row.compensatedMinutes)
            : formatMessage(copyPt.formatMin2, row.compensatedMinutes, row.minutes)}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "notes",
    header: copyPt.notes2,
    width: "wide",
    cell: (row) =>
      row.notes ? (
        <p
          className="line-clamp-2 whitespace-pre-line break-words text-caption text-muted-foreground"
          title={row.notes}
        >
          {row.notes}
        </p>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
];
