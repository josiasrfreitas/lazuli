"use client";
import type { ReactElement, ReactNode } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { CardEmpty, CardFrame } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import {
  ASSESSMENT_ROW_ORDER,
  COMPETENCE_LABELS,
  gradeLabel,
  type Competence,
} from "~/features/assessments/shared";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import { recordCard } from "./card-meta";
import { rowOf, type ComparedRow } from "./grades-card";
import type { StageCardsData } from "./attendance-card";
import styles from "./pedagogy-cards.module.css";

type Grades = StageCardsData["grades"];
type GradesOfSkill = Pick<ComparedRow, "blockOne" | "blockTwo" | "recovery">;

const NO_GRADES: GradesOfSkill = { blockOne: null, blockTwo: null, recovery: null };

/** Unit 1 to Unit 2: a direction per skill, in words and numbers. */
export function EvolutionCard({
  id,
  stage,
  failure,
}: {
  id: string;
  stage: StageCardsData | undefined;
  failure?: ReactNode;
}): ReactElement {
  return (
    <CardFrame
      card={recordCard(`evolution-${id}`, {
        title: copyPt.isTheStudentImproving,
        description: copyPt.fromUnitOneToUnitTwo,
      })}
      period={stage?.stage ?? null}
    >
      <div className={styles.short} aria-busy={!stage && !failure}>
        {failure ?? <EvolutionBody grades={stage?.grades} />}
      </div>
    </CardFrame>
  );
}

function EvolutionBody({ grades }: { grades: Grades | undefined }): ReactElement {
  if (grades?.competences.every((row) => row.blockTwo === null))
    return (
      <CardEmpty
        icon={<ChartNoAxesColumn aria-hidden="true" />}
        title={copyPt.notComparableYet}
        description={copyPt.progressAppearsWithBothUnits}
      />
    );
  const recovered = grades?.competences.some((row) => row.recovery !== null) ?? false;
  return (
    <div className={cards.tableWrap}>
      <table className={cn(cards.table, styles.evolution)}>
        <thead>
          <tr>
            <th scope="col">{copyPt.skill}</th>
            <th scope="col">{copyPt.unit12}</th>
            <th scope="col">{copyPt.unit2}</th>
            <th scope="col">{copyPt.changeBetweenUnits}</th>
            {recovered && <th scope="col">{copyPt.remedialWork}</th>}
          </tr>
        </thead>
        <tbody>
          {ASSESSMENT_ROW_ORDER.map((competence) => (
            <EvolutionRow
              key={competence}
              competence={competence}
              row={rowOf(grades, competence)}
              loading={!grades}
              recovered={recovered}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EvolutionRow({
  competence,
  row = NO_GRADES,
  loading,
  recovered,
}: {
  competence: Competence;
  row: GradesOfSkill | undefined;
  loading: boolean;
  recovered: boolean;
}): ReactElement {
  const arrival = useArrival(!loading);
  const { blockOne: from, blockTwo: to } = row;
  return (
    <tr>
      <th scope="row">{COMPETENCE_LABELS[competence]}</th>
      {loading ? (
        <>
          <td>
            <InlineSkeleton className="w-6" />
          </td>
          <td>
            <InlineSkeleton className="w-6" />
          </td>
          <td>
            <InlineSkeleton className="w-16" />
          </td>
        </>
      ) : (
        <>
          <td className={arrival}>{gradeLabel(from)}</td>
          <td className={arrival}>
            <strong>{gradeLabel(to)}</strong>
          </td>
          <td>
            <Change {...{ from, to, arrival }} />
          </td>
        </>
      )}
      {recovered && <td className={arrival}>{gradeLabel(row.recovery)}</td>}
    </tr>
  );
}

function Change({
  from,
  to,
  arrival,
}: {
  from: number | null;
  to: number | null;
  arrival: string | undefined;
}): ReactElement {
  if (from === null || to === null)
    return <span className={cn(cards.missing, arrival)}>{copyPt.gradeMissing}</span>;
  if (to === from) return <span className={arrival}>{copyPt.sameGrade}</span>;
  return (
    <span className={cn(styles.change, arrival)} data-down={to < from || undefined}>
      {to > from
        ? formatMessage(copyPt.formatWentUp, gradeLabel(to - from))
        : formatMessage(copyPt.formatWentDown, gradeLabel(from - to))}
    </span>
  );
}
