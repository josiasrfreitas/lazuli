"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { Badge, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { RatioBar, ratioTone } from "../kit/kit";
import {
  HEALTH,
  attendanceRate,
  formatGrade,
  formatRate,
  gradeTone,
  type MetricStudent,
} from "./model";
import styles from "./indicators.module.css";

export type IndicatorStudent = MetricStudent & {
  classes: string[];
  period: { present: number; absent: number };
};
type Order = "situation" | "attendance" | "grades" | "name";
const ORDERS: Record<Order, string> = {
  situation: copyPt.status,
  attendance: copyPt.attendance,
  grades: copyPt.average,
  name: "Nome",
};
const TONE_BADGE = {
  present: "success",
  absent: "destructive",
  warning: "warning",
  neutral: "neutral",
  default: "info",
} as const;

export function occurrenceLabel(total: number, open: number): string {
  const openLabel = `${open} ${open === 1 ? "aberta" : "abertas"}`;
  if (open === 0) return `${total} ${total === 1 ? "encerrada" : "encerradas"}`;
  return open === total ? openLabel : `${total} · ${openLabel}`;
}

function periodRate(row: IndicatorStudent): number | null {
  const marked = row.period.present + row.period.absent;
  return marked ? row.period.present / marked : null;
}

function byName(left: IndicatorStudent, right: IndicatorStudent): number {
  return left.name.localeCompare(right.name, "pt-BR");
}

function compare(order: Order): (left: IndicatorStudent, right: IndicatorStudent) => number {
  if (order === "name") return byName;
  if (order === "attendance")
    return (left, right) =>
      (attendanceRate(left.attendance) ?? 2) - (attendanceRate(right.attendance) ?? 2) ||
      byName(left, right);
  if (order === "grades")
    return (left, right) =>
      (left.grades ?? Number.POSITIVE_INFINITY) - (right.grades ?? Number.POSITIVE_INFINITY) ||
      byName(left, right);
  return (left, right) =>
    HEALTH[left.level].rank - HEALTH[right.level].rank ||
    (left.score ?? Number.POSITIVE_INFINITY) - (right.score ?? Number.POSITIVE_INFINITY) ||
    byName(left, right);
}

/** Every current student with the same indicators the coordination reads, weakest first. */
export function IndicatorStudents({
  rows,
  days,
}: {
  rows: IndicatorStudent[];
  days: number;
}): ReactElement {
  const [order, setOrder] = useState<Order>("situation");
  const sorted = rows.toSorted(compare(order));
  return (
    <div className={styles.students}>
      <div className={styles.studentsTools}>
        <span className={styles.toolLabel} id="indicator-order">
          {copyPt.sortBy}
        </span>
        <SegmentedControl
          size="sm"
          aria-labelledby="indicator-order"
          value={order}
          onValueChange={(value) => {
            if (value && Object.hasOwn(ORDERS, value)) setOrder(value as Order);
          }}
        >
          {Object.entries(ORDERS).map(([key, label]) => (
            <SegmentedControlItem key={key} value={key}>
              {label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      {sorted.length === 0 ? (
        <p className={styles.quiet}>{copyPt.noCurrentStudentsInThisSelection}</p>
      ) : (
        <table className={styles.table}>
          <caption className="sr-only">
            {copyPt.currentStudentsHealthSemesterAttendanceAttendanceLast} {days}{" "}
            {copyPt.daysAverageOfGradesAndIncidents}
          </caption>
          <thead>
            <tr>
              <th scope="col">{copyPt.student}</th>
              <th scope="col">{copyPt.status}</th>
              <th scope="col">{copyPt.attendance}</th>
              <th scope="col">
                {copyPt.last} {days} {copyPt.days}
              </th>
              <th scope="col">{copyPt.average}</th>
              <th scope="col">{copyPt.incidents}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <StudentRow key={row.id} row={row} days={days} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function StudentRow({ row, days }: { row: IndicatorStudent; days: number }): ReactElement {
  const rate = attendanceRate(row.attendance);
  const recent = periodRate(row);
  const health = HEALTH[row.level];
  return (
    <tr>
      <th scope="row" className={styles.studentCell}>
        <Link href={`/professor/alunos/${row.id}`} className={styles.studentLink}>
          <StudentAvatar name={row.name} colorKey={row.id} />
          <span className="min-w-0">
            <strong>{row.name}</strong>
            <span>{row.classes.join(" · ")}</span>
          </span>
        </Link>
      </th>
      <td data-label="Situação">
        <Badge variant={TONE_BADGE[health.tone]}>{health.label}</Badge>
      </td>
      <td data-label="Frequência" className={styles.rateCell}>
        <span data-tone={ratioTone(rate)}>{formatRate(rate)}</span>
        <RatioBar
          ratio={rate ?? 0}
          tone={ratioTone(rate)}
          label={formatMessage(copyPt.formatSemesterAttendance, formatRate(rate))}
        />
      </td>
      <td data-label={formatMessage(copyPt.formatLastDays, days)} className={styles.numeric}>
        {recent === null ? (
          <span className={styles.muted}>{copyPt.attendanceNotTaken}</span>
        ) : (
          <>
            <span data-tone={ratioTone(recent)}>{formatRate(recent)}</span>
            <span className={styles.muted}>
              {" "}
              · {row.period.absent} {row.period.absent === 1 ? "falta" : "faltas"}
            </span>
          </>
        )}
      </td>
      <td data-label="Média" className={styles.numeric}>
        <span data-tone={gradeTone(row.grades)}>{formatGrade(row.grades)}</span>
        {row.gradeCount > 0 && (
          <span className={styles.muted}>
            {" "}
            · {row.gradeCount} {row.gradeCount === 1 ? "nota" : "notas"}
          </span>
        )}
      </td>
      <td data-label="Ocorrências" className={styles.numeric}>
        {row.occurrences === 0 ? (
          <span className={styles.muted}>{copyPt.none2}</span>
        ) : (
          <span data-tone={row.pending > 0 ? "warning" : undefined}>
            {occurrenceLabel(row.occurrences, row.pending)}
          </span>
        )}
      </td>
    </tr>
  );
}
