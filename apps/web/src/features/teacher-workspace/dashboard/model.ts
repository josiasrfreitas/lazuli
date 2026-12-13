import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";
import type { KitTone } from "../kit/kit";

export type TeacherMetrics = RouterOutputs["teacherWorkspace"]["metrics"];
export type MetricStudent = TeacherMetrics["students"][number];
export type MetricClass = TeacherMetrics["classes"][number];
export type MetricBook = TeacherMetrics["books"][number];
export type HealthLevel = MetricStudent["level"];

const PERCENT = 100;
const PASSING_GRADE = 60;
const ATTENTION_ATTENDANCE = 0.75;
const METRICS_STALE_MS = 60_000;

/** Same thresholds as the coordination; "em formação" means too little evidence yet. */
export const HEALTH: Record<HealthLevel, { label: string; tone: KitTone; rank: number }> = {
  PRIORITY: { label: copyPt.priority, tone: "absent", rank: 0 },
  ATTENTION: { label: copyPt.needsAttention, tone: "warning", rank: 1 },
  HEALTHY: { label: copyPt.healthy, tone: "present", rank: 2 },
  INSUFFICIENT_DATA: { label: copyPt.inTraining, tone: "neutral", rank: 3 },
};

export function useTeacherMetrics(): QueryResult<TeacherMetrics> {
  return trpc.teacherWorkspace.metrics.useQuery(undefined, {
    staleTime: METRICS_STALE_MS,
    refetchOnWindowFocus: false,
  });
}

/** Attendance as a share of held class time; the API reports the absence share. */
export function attendanceRate(summary: { percent: number | null }): number | null {
  return summary.percent === null ? null : Math.max(0, 1 - summary.percent / PERCENT);
}

const percentFormatter = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 0,
});
const gradeFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function formatRate(rate: number | null | undefined): string {
  return rate === null || rate === undefined ? "—" : percentFormatter.format(rate);
}
export function formatGrade(grade: number | null | undefined): string {
  return grade === null || grade === undefined ? "—" : gradeFormatter.format(grade);
}
/** Grades within this margin above the cut still deserve attention. */
const GRADE_WARNING_MARGIN = 10;
export function gradeTone(grade: number | null | undefined): KitTone {
  if (grade === null || grade === undefined) return "neutral";
  if (grade < PASSING_GRADE) return "absent";
  return grade < PASSING_GRADE + GRADE_WARNING_MARGIN ? "warning" : "present";
}

export type AttentionReason = { key: string; label: string; tone: KitTone };

/** Why a student deserves a look now, most serious first. Empty means no signal. */
export function attentionReasons(student: MetricStudent): AttentionReason[] {
  const reasons: AttentionReason[] = [];
  if (student.level === "PRIORITY" || student.level === "ATTENTION")
    reasons.push({
      key: "health",
      label: HEALTH[student.level].label,
      tone: HEALTH[student.level].tone,
    });
  const rate = attendanceRate(student.attendance);
  if (rate !== null && rate < ATTENTION_ATTENDANCE)
    reasons.push({
      key: "attendance",
      label: formatMessage(copyPt.formatAttendance2, formatRate(rate)),
      tone: "absent",
    });
  if (student.grades !== null && student.grades < PASSING_GRADE)
    reasons.push({
      key: "grades",
      label: formatMessage(copyPt.formatAverage2, formatGrade(student.grades)),
      tone: "absent",
    });
  if (student.pending > 0)
    reasons.push({
      key: "occurrences",
      label:
        student.pending === 1
          ? copyPt.value1OpenIncident
          : formatMessage(copyPt.formatOpenIncidents, student.pending),
      tone: "warning",
    });
  return reasons;
}

export function attentionStudents(
  students: readonly MetricStudent[],
): { student: MetricStudent; reasons: AttentionReason[] }[] {
  return students
    .map((student) => ({ student, reasons: attentionReasons(student) }))
    .filter((row) => row.reasons.length > 0)
    .toSorted(
      (left, right) =>
        HEALTH[left.student.level].rank - HEALTH[right.student.level].rank ||
        right.reasons.length - left.reasons.length ||
        (attendanceRate(left.student.attendance) ?? 1) -
          (attendanceRate(right.student.attendance) ?? 1) ||
        left.student.name.localeCompare(right.student.name, "pt-BR"),
    );
}

/** The class each student belongs to, for labels in student-centred lists. */
export function classNamesByStudent(classes: readonly MetricClass[]): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const group of classes)
    for (const id of group.studentIds) names.set(id, [...(names.get(id) ?? []), group.name]);
  return names;
}
