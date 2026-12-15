"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import { PASS } from "~/features/assessments/shared";
import { Stat, TweenedValue } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter, Split, type Tone } from "~/features/analytics/meter";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ABSENCE_LIMIT, classAlerts } from "./class-model";
import { ClassRows } from "./class-rows";
import {
  className,
  decimal,
  firstAndLast,
  joined,
  percent,
  sentence,
  studentCount,
  whole,
  type RecordClass,
  type TeacherRecord,
} from "./format";
import {
  countLevel,
  mostAbsent,
  overTheLimit,
  rankedClasses,
  studentsOf,
  unitAverage,
  type HealthLevel,
} from "./indicators";
import { Reading } from "./reading";
import styles from "./indicators.module.css";

export type IndicatorBody = { data: TeacherRecord; id: string; back: string };
const FULL = 100;
/** A bar is full at half the lessons missed: past that, more length would say nothing new. */
const ABSENCE_SCALE = 50;
const MOST_ABSENT = 3;
const LEVELS: readonly { level: HealthLevel; tone: Tone; label: string }[] = [
  { level: "PRIORITY", tone: "danger", label: copyPt.priorityOfTeacher },
  { level: "ATTENTION", tone: "warning", label: copyPt.needsAttention3 },
  { level: "HEALTHY", tone: "success", label: copyPt.healthy },
  { level: "INSUFFICIENT_DATA", tone: "muted", label: sentence(copyPt.indicatorWithoutData) },
];

export function HealthBody({ data, back }: IndicatorBody): ReactElement {
  const toFollowUp = data.attention.students.length;
  const insufficient = data.studentCount - data.coveredStudents;
  const scored = data.coveredStudents;
  return (
    <div className={styles.health}>
      <div className={styles.levels}>
        <p>
          <strong>
            <TweenedValue value={toFollowUp} format={whole} />
          </strong>{" "}
          {formatMessage(
            scored === 1
              ? copyPt.formatScoredStudentToFollowUp
              : copyPt.formatScoredStudentsToFollowUp,
            scored,
          )}
        </p>
        <dl>
          {LEVELS.map(({ level, tone, label }) => (
            <div key={level} hidden={level === "INSUFFICIENT_DATA" && insufficient === 0}>
              <dt>
                <i data-tone={tone} /> {label}
              </dt>
              <dd>{countLevel(data.students, level)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <ClassRows rows={rankedClasses(data.classes, { by: (row) => row.score })} back={back}>
        {(row) => <HealthRow row={row} data={data} />}
      </ClassRows>
    </div>
  );
}

function HealthRow({ row, data }: { row: RecordClass; data: TeacherRecord }): ReactElement {
  const students = studentsOf(row, data);
  const levels = LEVELS.map((item) => ({ ...item, count: countLevel(students, item.level) }));
  const spoken = levels
    .filter(({ count }) => count > 0)
    .map(({ count, label }) => `${count} ${label.toLocaleLowerCase("pt-BR")}`);
  return (
    <>
      <Split
        label={formatMessage(copyPt.formatLabelled, className(row), joined(spoken))}
        segments={levels.map(({ level, tone, count }) => ({ key: level, value: count, tone }))}
      />
      <Reading
        label={copyPt.averageScore}
        value={row.score}
        format={whole}
        alert={classAlerts(row).score}
      />
    </>
  );
}

export function AbsenceBody({ data, back }: IndicatorBody): ReactElement {
  const over = data.students.filter((student) => overTheLimit(student)).length;
  const worst = mostAbsent(data, MOST_ABSENT);
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label={copyPt.absences} value={data.attendance.percent ?? 0} format={percent} />
        <Stat
          label={formatMessage(copyPt.formatMoreThanPercentAbsent, ABSENCE_LIMIT)}
          value={over}
          format={(value) =>
            formatMessage(copyPt.formatOf3, whole(value), studentCount(data.studentCount))
          }
        />
      </dl>
      <ClassRows
        rows={rankedClasses(data.classes, {
          by: (row) => row.attendance.percent,
          first: "highest",
        })}
        back={back}
      >
        {(row) => {
          const { absence } = classAlerts(row);
          const value = row.attendance.percent;
          return (
            <>
              <Meter
                value={value === null ? null : value / ABSENCE_SCALE}
                tone={absence ? "warning" : "info"}
              />
              <Reading label={copyPt.absences} value={value} format={percent} alert={absence} />
            </>
          );
        }}
      </ClassRows>
      {worst.length > 0 && (
        <p className={styles.people}>
          {copyPt.mostAbsent}{" "}
          {worst.map((student, index) => (
            <span key={student.id}>
              {index > 0 && ", "}
              <Link href={`/alunos/${student.id}?secao=pedagogico`}>
                {firstAndLast(student.name)}
              </Link>{" "}
              ({percent(student.attendance.percent ?? 0)})
            </span>
          ))}
        </p>
      )}
    </>
  );
}

export function GradesBody({ data, back }: IndicatorBody): ReactElement {
  const [first, second] = [unitAverage(data, "BLOCK_ONE"), unitAverage(data, "BLOCK_TWO")];
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label={copyPt.overallAverage} value={data.grades ?? 0} format={decimal} />
        <Stat
          label={copyPt.studentsWithAGrade}
          value={data.assessedStudents}
          format={(value) => formatMessage(copyPt.formatOf3, whole(value), data.studentCount)}
        />
        {first !== null && second !== null && (
          <Stat
            label={copyPt.fromUnitOneToTwo}
            value={second}
            format={(value) =>
              formatMessage(copyPt.formatUnitChange, decimal(first), decimal(value))
            }
          />
        )}
      </dl>
      <ClassRows rows={rankedClasses(data.classes, { by: (row) => row.grades })} back={back}>
        {(row) => <GradesRow row={row} />}
      </ClassRows>
      <p className={styles.key}>
        <i /> {formatMessage(copyPt.formatCutAt, PASS)}
      </p>
    </>
  );
}

function GradesRow({ row }: { row: RecordClass }): ReactElement {
  const alert = classAlerts(row).grades;
  return (
    <>
      <span className={styles.cutBar}>
        <Meter
          value={row.grades === null ? null : row.grades / FULL}
          tone={alert ? "warning" : "info"}
        />
        <svg aria-hidden="true">
          <line x1={`${PASS}%`} x2={`${PASS}%`} y1="0" y2="100%" />
        </svg>
      </span>
      <Reading label={copyPt.average} value={row.grades} format={decimal} alert={alert} />
    </>
  );
}
