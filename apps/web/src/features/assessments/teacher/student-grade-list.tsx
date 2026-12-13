"use client";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge, type BadgeVariant } from "@lazuli/ui";
import { ASSESSMENT_ROW_ORDER, COMPETENCE_LABELS, type Assessment } from "../shared";
import { currentScore, formatScore, scoreTone } from "./grade-model";
import styles from "./grades.module.css";

const SHORT: Record<(typeof ASSESSMENT_ROW_ORDER)[number], string> = {
  WRITTEN: "Writ.",
  LISTENING: "List.",
  ORAL: "Oral",
  PARTICIPATION: "Part.",
};

export function assessmentBadge(row: Assessment): { label: string; variant: BadgeVariant } {
  if (row.decision === "APPROVED") return { label: copyPt.approvalConfirmed, variant: "success" };
  if (row.decision === "REPEAT") return { label: copyPt.reportConfirmed, variant: "neutral" };
  if (row.status === "SUFFICIENT") return { label: copyPt.enough, variant: "success" };
  if (row.status === "NEEDS_SUPPORT") return { label: copyPt.undercut, variant: "warning" };
  return { label: copyPt.pendingGrades, variant: "neutral" };
}

/** Each student with the four competences as score cells; the row opens the student's grades. */
export function StudentGradeList({
  rows,
  showStage,
}: {
  rows: Assessment[];
  showStage: boolean;
}): ReactElement {
  return (
    <div>
      <div className={styles.columns} aria-hidden="true">
        <span>{copyPt.student}</span>
        <span className={styles.columnScores}>
          {ASSESSMENT_ROW_ORDER.map((competence) => (
            <span key={competence}>{COMPETENCE_LABELS[competence]}</span>
          ))}
        </span>
      </div>
      <ul className={styles.list}>
        {rows.map((row) => (
          <li key={row.progressId}>
            <StudentGradeRow row={row} showStage={showStage} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function StudentGradeRow({
  row,
  showStage,
}: {
  row: Assessment;
  showStage: boolean;
}): ReactElement {
  const badge = assessmentBadge(row);
  return (
    <Link
      href={`/professor/alunos/${row.student.id}?secao=notas&progresso=${row.progressId}`}
      className={styles.row}
    >
      <span className={styles.identity}>
        <span className={styles.name}>{row.student.fullName}</span>
        <span className={styles.meta}>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {showStage && <span>{row.stage.name}</span>}
        </span>
      </span>
      <ChevronRight className={`size-4 ${styles.chevron}`} aria-hidden="true" />
      <span className={styles.scores}>
        {ASSESSMENT_ROW_ORDER.map((competence) => {
          const score = currentScore(row.results.find((item) => item.competence === competence));
          return (
            <span
              key={competence}
              className={styles.cell}
              data-tone={scoreTone(score.value)}
              data-partial={score.partial}
              aria-label={`${COMPETENCE_LABELS[competence]}: ${
                score.value === null
                  ? copyPt.notNoticed
                  : `${formatScore(score.value)}${score.partial ? copyPt.suffixJustOneUnit : ""}`
              }`}
            >
              <span className={styles.cellLabel} aria-hidden="true">
                {SHORT[competence]}
              </span>
              <span className={styles.cellValue} aria-hidden="true">
                {formatScore(score.value)}
              </span>
            </span>
          );
        })}
      </span>
    </Link>
  );
}
