"use client";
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
  { status: "SUFFICIENT", label: "Suficientes", tone: "pass" },
  { status: "NEEDS_SUPPORT", label: "Abaixo do corte", tone: "below" },
  { status: "INCOMPLETE", label: "Com notas pendentes", tone: "empty" },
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
      title="Visão da turma"
      description="Média atual por competência. O traço marca o corte de 60."
      labelledBy="grades-overview"
    >
      <div className={styles.overview}>
        <div className="grid min-w-0 gap-5">
          <div className={styles.average}>
            <span className={styles.averageValue} data-tone={scoreTone(average)}>
              {formatScore(average)}
            </span>
            <span className={styles.averageCaption}>
              média geral · {graded} de {rows.length} {rows.length === 1 ? "aluno" : "alunos"} com
              notas
            </span>
          </div>
          <CompetenceBars rows={rows} />
        </div>
        <div className={styles.filters} role="group" aria-label="Filtrar alunos por situação">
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
                    ? `${COMPETENCE_LABELS[competence]}: sem notas`
                    : `${COMPETENCE_LABELS[competence]}: média ${formatScore(average)} de ${count} ${count === 1 ? "aluno" : "alunos"}, corte ${PASS}`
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
