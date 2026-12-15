"use client";
import type { ReactElement } from "react";
import { PASS } from "~/features/assessments/shared";
import { useTweenedNumber } from "~/features/catalog-blocks/use-motion";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { decimal, shortDate, type RecordClass } from "./format";
import { Reading } from "./reading";
import styles from "./class-meters.module.css";

const FULL = 100;

function Bar({ share }: { share: number }): ReactElement {
  const width = useTweenedNumber(share * FULL);
  return (
    <svg className={styles.bar} aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 4">
      <rect width="100" height="4" data-track />
      <rect width={width} height="4" />
    </svg>
  );
}

/** How much of the class was there. */
export function PresenceBar({ marked, absent }: { marked: number; absent: number }): ReactElement {
  return <Bar share={marked > 0 ? (marked - absent) / marked : 0} />;
}

/** Lessons given out of the planned ones, and the day of the last. */
export function ClassProgress({
  calendar: { elapsed, total, endsOn },
}: {
  calendar: RecordClass["calendar"];
}): ReactElement {
  const left = total - elapsed;
  return (
    <div className={styles.progress}>
      <p>
        <strong>{formatMessage(copyPt.formatLessonOfTotal, elapsed, total)}</strong>
        {endsOn && <span>{formatMessage(copyPt.formatEndsIn, shortDate(endsOn))}</span>}
      </p>
      <Bar share={total > 0 ? elapsed / total : 0} />
      <p>{leftText(left)}</p>
    </div>
  );
}

function leftText(left: number): string {
  if (left === 0) return copyPt.noLessonLeftInSemester;
  return formatMessage(
    left === 1 ? copyPt.formatLessonLeftInSemester : copyPt.formatLessonsLeftInSemester,
    left,
  );
}

const UNITS = [
  { phase: "BLOCK_ONE", name: copyPt.unit12, always: true },
  { phase: "BLOCK_TWO", name: copyPt.unit2, always: true },
  { phase: "RECOVERY", name: copyPt.remedialWork, always: false },
];

/** Average of each unit against the cut; a unit nobody has yet says so. */
export function ClassUnits({ row }: { row: RecordClass }): ReactElement {
  const units = UNITS.flatMap(({ phase, name, always }) => {
    const unit = row.phases.find((item) => item.phase === phase);
    const average = unit?.average ?? null;
    return average !== null || always
      ? [{ phase, name, average, assessed: unit?.assessed ?? 0 }]
      : [];
  });
  return (
    <ul className={styles.units}>
      {units.map(({ phase, ...unit }) => (
        <Unit key={phase} {...unit} students={row.studentCount} />
      ))}
    </ul>
  );
}

function Unit({
  name,
  average,
  assessed,
  students,
}: {
  name: string;
  average: number | null;
  assessed: number;
  students: number;
}): ReactElement {
  const low = average !== null && average < PASS;
  const graded = students === 1 ? copyPt.formatGradedOfStudent : copyPt.formatGradedOfStudents;
  return (
    <li>
      <span>{name}</span>
      <UnitBar average={average} low={low} />
      <Reading
        value={average}
        format={decimal}
        alert={low ? formatMessage(copyPt.formatBelowValue, PASS) : undefined}
      />
      <small>
        {average === null ? copyPt.noGradeYet : formatMessage(graded, assessed, students)}
      </small>
    </li>
  );
}

function UnitBar({ average, low }: { average: number | null; low: boolean }): ReactElement {
  const width = useTweenedNumber(average ?? 0);
  return (
    <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 10">
      <rect width="100" height="4" y="3" data-track />
      <rect width={width} height="4" y="3" data-low={low || undefined} />
      <line x1={PASS} x2={PASS} y1="0" y2="10" />
    </svg>
  );
}
