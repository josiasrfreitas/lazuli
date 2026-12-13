import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { TeacherHealthStudent } from "./teacher-health-student";
import type { ReactElement } from "react";
import { Check } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import styles from "./teacher-overview.module.css";

const HIGHLIGHT_COUNT = 3;
const INDICATOR_COUNT = 4;

export function TeacherHealthHighlights({
  data,
}: {
  data: RouterOutputs["teachers"]["metrics"];
}): ReactElement {
  const flagged = data.students
    .filter((student) => student.level === "ATTENTION" || student.level === "PRIORITY")
    .toSorted(
      (left, right) =>
        (left.score ?? 0) - (right.score ?? 0) || left.name.localeCompare(right.name, "pt-BR"),
    )
    .slice(0, HIGHLIGHT_COUNT);
  const highlightedIds = new Set(flagged.map((student) => student.id));
  const highest = data.students
    .filter((student) => student.score !== null && !highlightedIds.has(student.id))
    .toSorted(
      (left, right) =>
        (right.score ?? 0) - (left.score ?? 0) || left.name.localeCompare(right.name, "pt-BR"),
    )
    .slice(0, HIGHLIGHT_COUNT);
  return (
    <div className={styles.healthContext}>
      {[
        { title: copyPt.needsCloseAttention, students: flagged },
        { title: copyPt.higherScores, students: highest },
      ].map(({ title, students }) =>
        students.length > 0 ? (
          <section key={title} className={styles.healthContext} aria-label={title}>
            <h3 className={styles.healthFocusHeading}>{title}</h3>
            <ul className={styles.healthFocusList}>
              {students.map((student) => (
                <TeacherHealthStudent key={student.id} student={student} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {flagged.length === 0 && (
        <p className={styles.healthClear}>
          <Check aria-hidden="true" />
          {data.coveredStudents > 0
            ? copyPt.noStudentWithAScoreInAttentionOrPriority
            : copyPt.theresStillNoScoresToGoWithIt}
        </p>
      )}
    </div>
  );
}

export function TeacherHealthCoverage({
  data,
}: {
  data: RouterOutputs["teachers"]["metrics"];
}): ReactElement {
  const partial = data.students.filter(
    (student) => student.score !== null && student.availableIndicators < INDICATOR_COUNT,
  ).length;
  const missing = data.studentCount - data.coveredStudents;
  return (
    <p className={styles.healthCoverage}>
      {missing > 0 ? formatMessage(copyPt.formatWithInsufficientData, missing) : ""}
      {coverageLabel({ partial, covered: data.coveredStudents })}
    </p>
  );
}

function coverageLabel({ partial, covered }: { partial: number; covered: number }): string {
  if (partial > 0) {
    const cohort =
      partial === 1 ? copyPt.studentWithPartialIndicators : copyPt.studentsWithPartialIndicators;
    return formatMessage(copyPt.formatMissingDataDoesNotCountAsZero, partial, cohort);
  }
  return covered > 0
    ? copyPt.theStudentsEvaluatedHaveTheFourIndicatorsAvailable
    : copyPt.tracksAppearAsTheRecordsAreFilledOut;
}
