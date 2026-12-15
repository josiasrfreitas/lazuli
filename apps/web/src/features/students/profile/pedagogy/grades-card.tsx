"use client";
import type { ReactElement, ReactNode } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { InlineSkeleton, useArrival } from "@lazuli/ui";
import { CardEmpty, CardFrame, CardNote, Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter } from "~/features/analytics/meter";
import {
  ASSESSMENT_ROW_ORDER,
  COMPETENCE_LABELS,
  MAX,
  PASS,
  type Competence,
} from "~/features/assessments/shared";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import { recordCard } from "./card-meta";
import { StatLoading } from "./loading-parts";
import type { StageCardsData } from "./attendance-card";
import styles from "./pedagogy-cards.module.css";

type Grades = StageCardsData["grades"];
export type ComparedRow = Grades["competences"][number];

const listed = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const oneDecimal = (value: number): string =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const wholeGrade = (value: number | null): string =>
  value === null ? "—" : String(Math.round(value));

export function rowOf(grades: Grades | undefined, competence: Competence): ComparedRow | undefined {
  return grades?.competences.find((row) => row.competence === competence);
}

export function GradesCard({
  id,
  stage,
  failure,
  footer,
}: {
  id: string;
  stage: StageCardsData | undefined;
  failure?: ReactNode;
  footer: ReactNode;
}): ReactElement {
  return (
    <CardFrame
      card={recordCard(`grades-${id}`, {
        title: copyPt.howIsTheStudentBesideTheClass,
        description: copyPt.averageOfTheUnitsBySkill,
      })}
      period={stage?.stage ?? null}
      footer={footer}
    >
      <div className={styles.tall} aria-busy={!stage && !failure}>
        {failure ?? <GradesBody grades={stage?.grades} />}
      </div>
    </CardFrame>
  );
}

function GradesBody({ grades }: { grades: Grades | undefined }): ReactElement {
  if (grades?.average === null)
    return (
      <CardEmpty
        icon={<ChartNoAxesColumn aria-hidden="true" />}
        title={copyPt.noGradesInThisStage}
        description={copyPt.gradesAppearWithUnitOne}
      />
    );
  return (
    <>
      <dl className={cards.stats}>
        {grades?.average === undefined ? (
          <>
            <StatLoading lead detail label={copyPt.averageOfTheStudent} />
            <StatLoading label={copyPt.averageClass} />
          </>
        ) : (
          <>
            <Stat
              lead
              label={copyPt.averageOfTheStudent}
              value={grades.average}
              format={oneDecimal}
              detail={<CutDetail grades={grades} />}
            />
            {grades.classAverage !== null && (
              <Stat label={copyPt.averageClass} value={grades.classAverage} format={oneDecimal} />
            )}
          </>
        )}
      </dl>
      <ul className={styles.gradeRows}>
        {ASSESSMENT_ROW_ORDER.map((competence) => (
          <GradeRow
            key={competence}
            competence={competence}
            row={rowOf(grades, competence)}
            loading={!grades}
          />
        ))}
      </ul>
      {grades?.withoutClass ? (
        <CardNote>
          {grades.withoutClass === "NOT_A_GROUP"
            ? copyPt.individualLessonHasNoClass
            : copyPt.tooFewClassmatesToCompare}
        </CardNote>
      ) : (
        <p className={styles.key}>
          <i className={styles.keyBar} /> {copyPt.student} <i className={styles.keyTick} />{" "}
          {copyPt.averageClass}
        </p>
      )}
    </>
  );
}

function CutDetail({ grades }: { grades: Grades }): ReactElement {
  const below = ASSESSMENT_ROW_ORDER.filter(
    (competence) => (rowOf(grades, competence)?.value ?? PASS) < PASS,
  ).map((competence) => COMPETENCE_LABELS[competence]);
  return (
    <span className={styles.detail} data-alert={below.length > 0 || undefined}>
      {below.length > 0
        ? formatMessage(copyPt.formatBelowTheCut, listed.format(below), PASS)
        : formatMessage(copyPt.formatAllAboveTheCut, PASS)}
    </span>
  );
}

function GradeRow({
  competence,
  row,
  loading,
}: {
  competence: Competence;
  row: ComparedRow | undefined;
  loading: boolean;
}): ReactElement {
  const arrival = useArrival(!loading);
  const value = row?.value ?? null;
  const classAverage = row?.classAverage ?? null;
  return (
    <li>
      <span>{COMPETENCE_LABELS[competence]}</span>
      <span className={styles.gradeBar}>
        <Meter value={value === null ? null : value / MAX} tone="info" />
        {classAverage !== null && (
          <svg
            className={styles.tick}
            viewBox={`0 0 ${MAX} 10`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <line
              x1={classAverage}
              x2={classAverage}
              y1="0"
              y2="10"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </span>
      <strong className={arrival}>
        {loading ? <InlineSkeleton className="w-6" /> : wholeGrade(value)}
      </strong>
      <small className={arrival}>
        {loading && <InlineSkeleton className="w-12" />}
        {classAverage !== null && formatMessage(copyPt.formatClassGrade, wholeGrade(classAverage))}
      </small>
    </li>
  );
}
