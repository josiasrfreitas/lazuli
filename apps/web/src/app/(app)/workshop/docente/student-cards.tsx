"use client";
import type { ReactElement } from "react";
import { Stat, TweenedValue } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter, Split, type Tone } from "~/features/analytics/meter";
import { levelCounts, mostAbsent, summaryOf } from "./analytics";
import { classAlerts, Reading } from "./class-item";
import { ClassRows } from "./class-rows";
import { classTitle, decimal, firstAndLast, percent, plural, whole } from "./format";
import {
  ABSENCE_LIMIT,
  absenceOf,
  GRADE_CUT,
  studentsOf,
  type ClassRow,
  type Level,
  type Teacher,
} from "./model";
import styles from "./analytics.module.css";

const TONES: Record<Level, { tone: Tone; label: string }> = {
  HEALTHY: { tone: "success", label: "Saudável" },
  ATTENTION: { tone: "warning", label: "Requer atenção" },
  PRIORITY: { tone: "danger", label: "Prioritário" },
  INSUFFICIENT_DATA: { tone: "muted", label: "Sem dado" },
};
const LEVEL_ORDER: Level[] = ["PRIORITY", "ATTENTION", "HEALTHY", "INSUFFICIENT_DATA"];
/** Nulls last, whatever the direction. */
function ranked(
  rows: ClassRow[],
  value: (row: ClassRow) => number | null,
  highest = false,
): ClassRow[] {
  return rows.toSorted((left, right) => {
    const [a, b] = [value(left), value(right)];
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return highest ? b - a : a - b;
  });
}

export function HealthBody({ teacher }: { teacher: Teacher }): ReactElement {
  const counts = levelCounts(studentsOf(teacher));
  const total = summaryOf(teacher);
  return (
    <div className={styles.health}>
      <div className={styles.levels}>
        <p>
          <strong>
            <TweenedValue value={counts.PRIORITY + counts.ATTENTION} format={whole} />
          </strong>{" "}
          de {plural(total.scored, "aluno com score", "alunos com score")} para acompanhar
        </p>
        <dl>
          {LEVEL_ORDER.filter((level) => level !== "INSUFFICIENT_DATA" || counts[level] > 0).map(
            (level) => (
              <div key={level}>
                <dt>
                  <i data-tone={TONES[level].tone} /> {TONES[level].label}
                </dt>
                <dd>{counts[level]}</dd>
              </div>
            ),
          )}
        </dl>
      </div>
      <ClassRows rows={ranked(teacher.classes, (row) => row.score)}>
        {(row) => {
          const own = levelCounts(row.students);
          const spoken = LEVEL_ORDER.filter((level) => own[level] > 0)
            .map((level) => `${own[level]} ${TONES[level].label.toLocaleLowerCase("pt-BR")}`)
            .join(", ");
          return (
            <>
              <Split
                label={`${classTitle(row)}: ${spoken}`}
                segments={LEVEL_ORDER.map((level) => ({
                  key: level,
                  value: own[level],
                  tone: TONES[level].tone,
                }))}
              />
              <Reading
                label="Score médio"
                value={row.score}
                format={whole}
                alert={classAlerts(row).score}
              />
            </>
          );
        }}
      </ClassRows>
    </div>
  );
}

export function AbsenceBody({ teacher }: { teacher: Teacher }): ReactElement {
  const { absence, students } = summaryOf(teacher);
  const over = studentsOf(teacher).filter((row) => (absenceOf(row) ?? 0) > ABSENCE_LIMIT).length;
  const worst = mostAbsent(teacher, 3);
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label="Faltas" value={absence ?? 0} format={percent} />
        <Stat
          label={`Acima de ${ABSENCE_LIMIT}% de faltas`}
          value={over}
          format={(value) => `${whole(value)} de ${plural(students, "aluno", "alunos")}`}
        />
      </dl>
      <ClassRows rows={ranked(teacher.classes, (row) => row.absence, true)}>
        {(row) => (
          <>
            <Meter
              value={row.absence === null ? null : row.absence / 50}
              tone={classAlerts(row).absence ? "warning" : "info"}
            />
            <Reading
              label="Faltas"
              value={row.absence}
              format={percent}
              alert={classAlerts(row).absence}
            />
          </>
        )}
      </ClassRows>
      {worst.length > 0 && (
        <p className={styles.people}>
          Faltam mais:{" "}
          {worst.map((student, index) => (
            <span key={student.id}>
              {index > 0 && ", "}
              <a href={`#${student.id}`}>{firstAndLast(student.name)}</a> ({student.absent} de{" "}
              {student.held})
            </span>
          ))}
        </p>
      )}
    </>
  );
}

export function GradesBody({ teacher }: { teacher: Teacher }): ReactElement {
  const { grade, graded, students, units } = summaryOf(teacher);
  const [first, second] = units;
  return (
    <>
      <dl className={cards.stats}>
        <Stat lead label="Média geral" value={grade ?? 0} format={decimal} />
        <Stat
          label="Alunos com nota"
          value={graded}
          format={(value) => `${whole(value)} de ${students}`}
        />
        {first !== null && second !== null && (
          <Stat
            label="Da Unidade 1 para a 2"
            value={second}
            format={(value) => `${decimal(first)} → ${decimal(value)}`}
          />
        )}
      </dl>
      <ClassRows rows={ranked(teacher.classes, (row) => row.grade)}>
        {(row) => (
          <>
            <span className={styles.cutBar}>
              <Meter
                value={row.grade === null ? null : row.grade / 100}
                tone={classAlerts(row).grade ? "warning" : "info"}
              />
              <svg aria-hidden="true">
                <line x1={`${GRADE_CUT}%`} x2={`${GRADE_CUT}%`} y1="0" y2="100%" />
              </svg>
            </span>
            <Reading
              label="Média"
              value={row.grade}
              format={decimal}
              alert={classAlerts(row).grade}
            />
          </>
        )}
      </ClassRows>
      <p className={styles.key}>
        <i /> Corte de {GRADE_CUT}
      </p>
    </>
  );
}
