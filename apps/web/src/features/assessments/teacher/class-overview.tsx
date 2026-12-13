"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Panel, RatioBar } from "~/features/teacher-workspace/kit/kit";
import { COMPETENCE_LABELS, MAX, PASS, type Assessment } from "../shared";
import {
  classAverage,
  competenceAverages,
  formatScore,
  scoreTone,
  type ScoreTone,
} from "./grade-model";
import styles from "./grades.module.css";

export type StatusFilter = "all" | Assessment["status"];

const BAR_TONES = { pass: "present", below: "absent", empty: "neutral" } as const satisfies Record<
  ScoreTone,
  string
>;

const FILTERS: { status: Assessment["status"]; label: string; tone: ScoreTone }[] = [
  { status: "SUFFICIENT", label: copyPt.enough2, tone: "pass" },
  { status: "NEEDS_SUPPORT", label: copyPt.undercut, tone: "below" },
  { status: "INCOMPLETE", label: copyPt.withOutstandingGrades, tone: "empty" },
];

/** The class at a glance: overall mean, each competence against the cut, and status filters. */
export function ClassOverview({
  rows,
  filter,
  onFilter,
}: {
  rows: Assessment[];
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
}): ReactElement {
  const average = classAverage(rows);
  const graded = rows.filter((row) => row.grades.length > 0).length;
  return (
    <Panel
      title={copyPt.classView}
      description={copyPt.currentAverageByCompetency}
      labelledBy="grades-overview"
    >
      <div className={styles.overview}>
        <div className="grid min-w-0 gap-5">
          <div className={styles.average}>
            <span className={styles.averageValue} data-tone={scoreTone(average)}>
              {formatScore(average)}
            </span>
            <span className={styles.averageCaption}>
              {copyPt.generalAverageWithSeparator} {graded} {copyPt.of} {rows.length}{" "}
              {rows.length === 1 ? "aluno" : "alunos"} {copyPt.withGrades}
            </span>
          </div>
          <CompetenceBars rows={rows} />
        </div>
        <div className={styles.filters} role="group" aria-label={copyPt.filterStudentsByStatus}>
          {FILTERS.map((item) => {
            const count = rows.filter((row) => row.status === item.status).length;
            const pressed = filter === item.status;
            return (
              <button
                key={item.status}
                type="button"
                className={styles.filter}
                data-tone={item.tone}
                aria-pressed={pressed}
                onClick={() => onFilter(pressed ? "all" : item.status)}
              >
                <span className={styles.filterCount}>{count}</span>
                <span className={styles.filterLabel}>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}

function CompetenceBars({ rows }: { rows: Assessment[] }): ReactElement {
  return (
    <dl className={styles.bars}>
      {competenceAverages(rows).map(({ competence, average, count }) => {
        const tone = scoreTone(average);
        return (
          <div key={competence} className={styles.barRow}>
            <dt>{COMPETENCE_LABELS[competence]}</dt>
            <dd className={styles.barTrack}>
              <RatioBar
                ratio={(average ?? 0) / MAX}
                tone={BAR_TONES[tone]}
                label={
                  average === null
                    ? formatMessage(copyPt.formatNoGrades, COMPETENCE_LABELS[competence])
                    : formatMessage(
                        copyPt.formatAverageAcrossPassingGrade,
                        COMPETENCE_LABELS[competence],
                        formatScore(average),
                        count,
                        count === 1 ? "aluno" : "alunos",
                        PASS,
                      )
                }
              />
            </dd>
            <dd className={styles.barValue} data-tone={tone}>
              {formatScore(average)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
