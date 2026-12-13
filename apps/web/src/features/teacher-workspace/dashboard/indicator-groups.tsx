import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { RatioBar, ratioTone } from "../kit/kit";
import {
  attendanceRate,
  formatGrade,
  formatRate,
  gradeTone,
  type MetricBook,
  type MetricClass,
  type MetricStudent,
  attentionReasons,
} from "./model";
import styles from "./indicators.module.css";

const PHASES: Record<string, string> = {
  BLOCK_ONE: copyPt.block1,
  BLOCK_TWO: copyPt.block2,
  RECOVERY: copyPt.remedialWork,
};
const GRADE_SCALE = 100;

/** The teacher's own classes side by side; no comparison with colleagues. */
export function ClassComparison({
  classes,
  students,
}: {
  classes: MetricClass[];
  students: MetricStudent[];
}): ReactElement {
  if (classes.length === 0)
    return <p className={styles.quiet}>{copyPt.noClassesUnderYourResponsibilityThisSemester}</p>;
  const byId = new Map(students.map((row) => [row.id, row]));
  return (
    <ul className={styles.classes}>
      {classes
        .toSorted((left, right) => left.name.localeCompare(right.name, "pt-BR"))
        .map((group) => {
          const rate = attendanceRate(group.attendance);
          const attention = group.studentIds.filter((id) => {
            const student = byId.get(id);
            return student ? attentionReasons(student).length > 0 : false;
          }).length;
          return (
            <li key={group.id}>
              <Link href={`/professor/turmas/${group.id}`} className={styles.classCard}>
                <span className={styles.classHead}>
                  <strong>{group.name}</strong>
                  <span>{group.stages.join(" · ")}</span>
                </span>
                <dl className={styles.classFigures}>
                  <div>
                    <dt>{copyPt.attendance}</dt>
                    <dd data-tone={ratioTone(rate)}>{formatRate(rate)}</dd>
                  </div>
                  <div>
                    <dt>{copyPt.average}</dt>
                    <dd data-tone={gradeTone(group.grades)}>{formatGrade(group.grades)}</dd>
                  </div>
                  <div>
                    <dt>{copyPt.students}</dt>
                    <dd>{group.studentCount}</dd>
                  </div>
                  <div>
                    <dt>{copyPt.needsAttention}</dt>
                    <dd data-tone={attention ? "warning" : undefined}>{attention}</dd>
                  </div>
                </dl>
                <RatioBar
                  ratio={rate ?? 0}
                  tone={ratioTone(rate)}
                  label={formatMessage(copyPt.formatAttendanceFor2, group.name, formatRate(rate))}
                />
                <span className={styles.classFoot}>
                  {copyPt.confirmedAttendanceRecordsLabel} {group.calls.confirmed} {copyPt.of}{" "}
                  {group.calls.due}
                </span>
              </Link>
            </li>
          );
        })}
    </ul>
  );
}

/** Grade averages per book and assessment phase, on the school's 0–100 scale. */
export function BookGrades({ books }: { books: MetricBook[] }): ReactElement {
  const graded = books.filter((book) => book.gradeCount > 0);
  if (graded.length === 0)
    return <p className={styles.quiet}>{copyPt.thereAreNoGradesReleasedThisSemester}</p>;
  return (
    <ul className={styles.books}>
      {graded.map((book) => (
        <li key={book.id} className={styles.book}>
          <div className={styles.bookHead}>
            <strong>{book.name}</strong>
            <span data-tone={gradeTone(book.average)}>{formatGrade(book.average)}</span>
          </div>
          <span className={styles.muted}>
            {book.assessedStudents} {copyPt.of} {book.studentCount}{" "}
            {copyPt.studentsEvaluatedWithSeparator} {book.gradeCount}{" "}
            {book.gradeCount === 1 ? "nota" : "notas"}
          </span>
          <dl className={styles.phases}>
            {book.phases.map((phase) => (
              <div key={phase.phase}>
                <dt>{PHASES[phase.phase] ?? phase.phase}</dt>
                <dd>
                  <span data-tone={gradeTone(phase.average)}>{formatGrade(phase.average)}</span>
                  <RatioBar
                    ratio={(phase.average ?? 0) / GRADE_SCALE}
                    tone={phase.average === null ? "neutral" : gradeTone(phase.average)}
                    label={`${PHASES[phase.phase] ?? phase.phase}: ${formatGrade(phase.average)}`}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
