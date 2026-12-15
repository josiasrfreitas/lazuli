"use client";
import type { ReactElement, ReactNode } from "react";
import { ChevronRight, ClipboardX, HeartPulse, TriangleAlert } from "lucide-react";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import { studentHealthLevel } from "@lazuli/domain";
import motion from "~/features/catalog-blocks/motion.module.css";
import { classPending } from "./attention";
import { classTitle, cohort, decimal, percent, schedule, TYPE_LABEL, when, whole } from "./format";
import { ABSENCE_LIMIT, GRADE_CUT, hasNumbers, type ClassRow } from "./model";
import styles from "./class-item.module.css";

/*
 * One class, said by stage, days and time, never by its code. `row` is a line of a list whose
 * columns align under ClassList's heading; `compact` is a choice in a narrow column. Both need
 * only a ClassRow, so other screens can use them.
 */

export function ClassIdentity({ row }: { row: ClassRow }): ReactElement {
  return (
    <span className={styles.identity}>
      <span className={styles.title}>
        <strong title={row.stages.length > 1 ? row.stages.join(", ") : undefined}>
          {classTitle(row)}
        </strong>
        {row.type !== "REGULAR" && <Badge variant="neutral">{TYPE_LABEL[row.type]}</Badge>}
      </span>
      <small>{schedule(row.slots)}</small>
    </span>
  );
}

/** A number that asks for attention carries a mark and words, not only a colour. */
export function Reading({
  value,
  format,
  alert,
  label,
}: {
  value: number | null;
  format: (value: number) => string;
  alert?: string | undefined;
  label: string;
}): ReactElement {
  return (
    <span className={styles.reading} data-alert={alert ? true : undefined} title={alert}>
      <span className="sr-only">{label}: </span>
      {alert && <TriangleAlert aria-hidden="true" />}
      {value === null ? <span className={styles.missing}>sem dado</span> : format(value)}
      {alert && <span className="sr-only">, {alert}</span>}
    </span>
  );
}

export function classAlerts(row: Pick<ClassRow, "score" | "grade" | "absence">): {
  score: string | undefined;
  grade: string | undefined;
  absence: string | undefined;
} {
  const level = studentHealthLevel(row.score);
  return {
    score: level === "ATTENTION" || level === "PRIORITY" ? "abaixo de 80" : undefined,
    grade: row.grade !== null && row.grade < GRADE_CUT ? `abaixo de ${GRADE_CUT}` : undefined,
    absence:
      row.absence !== null && row.absence > ABSENCE_LIMIT
        ? `acima de ${ABSENCE_LIMIT}%`
        : undefined,
  };
}

function Pending({ row }: { row: ClassRow }): ReactElement {
  const { calls, care } = classPending(row);
  return (
    <span className={styles.pending}>
      {calls && (
        <span data-tone="warning">
          <ClipboardX aria-hidden="true" /> {calls}
        </span>
      )}
      {care && (
        <span>
          <HeartPulse aria-hidden="true" /> {care}
        </span>
      )}
    </span>
  );
}

export function ClassItem({ row, numbers }: { row: ClassRow; numbers: boolean }): ReactElement {
  const alerts = classAlerts(row);
  return (
    <a className={styles.row} data-numbers={numbers || undefined} href={`#${row.id}`}>
      <ClassIdentity row={row} />
      <span className={styles.cohort}>{cohort(row)}</span>
      <span className={styles.next}>
        <span className={styles.inlineLabel}>Próxima </span>
        {row.next ? when(row.next) : "Sem aula marcada"}
      </span>
      <Pending row={row} />
      {numbers &&
        (hasNumbers(row) ? (
          <span className={styles.numbers}>
            <Reading label="Score" value={row.score} format={whole} alert={alerts.score} />
            <Reading label="Média" value={row.grade} format={decimal} alert={alerts.grade} />
            <Reading label="Faltas" value={row.absence} format={percent} alert={alerts.absence} />
          </span>
        ) : (
          <span className={styles.waiting}>Números depois da 1ª chamada</span>
        ))}
      <ChevronRight aria-hidden="true" className={styles.chevron} />
    </a>
  );
}

/** The aligned list. With no number in any class the three columns leave instead of repeating. */
export function ClassList({
  rows,
  loading = false,
  footer,
}: {
  rows: ClassRow[];
  loading?: boolean;
  footer?: ReactNode;
}): ReactElement {
  const numbers = loading || rows.some((row) => hasNumbers(row));
  return (
    <div className={styles.list} aria-busy={loading || undefined}>
      <div className={styles.heading} data-numbers={numbers || undefined} aria-hidden="true">
        <span>Turma</span>
        <span>Alunos</span>
        <span>Próxima aula</span>
        <span>Pendente</span>
        {numbers && (
          <span className={styles.numbers}>
            <span>Score</span>
            <span>Média</span>
            <span>Faltas</span>
          </span>
        )}
        <span />
      </div>
      <ul className={motion.stagger}>
        {loading
          ? [0, 1, 2, 3].map((key) => (
              <li key={key}>
                <ClassItemLoading />
              </li>
            ))
          : rows.map((row) => (
              <li key={row.id}>
                <ClassItem row={row} numbers={numbers} />
              </li>
            ))}
      </ul>
      {footer && <p className={styles.footer}>{footer}</p>}
    </div>
  );
}

function ClassItemLoading(): ReactElement {
  return (
    <div className={styles.row} data-numbers>
      <span className={styles.identity}>
        <InlineSkeleton className="h-4 w-28" />
        <InlineSkeleton className="h-3 w-48" />
      </span>
      <InlineSkeleton className="h-3 w-16" />
      <InlineSkeleton className="h-3 w-24" />
      <InlineSkeleton className="h-3 w-32" />
      <span className={styles.numbers}>
        <InlineSkeleton className="h-4 w-8" />
        <InlineSkeleton className="h-4 w-8" />
        <InlineSkeleton className="h-4 w-8" />
      </span>
      <span />
    </div>
  );
}

/** A class as a choice: the pending mark and the next lesson, without any indicator. */
export function ClassChoice({
  row,
  selected,
  onSelect,
}: {
  row: ClassRow;
  selected: boolean;
  onSelect: () => void;
}): ReactElement {
  const { calls, care } = classPending(row);
  return (
    <button
      type="button"
      className={styles.choice}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
    >
      <ClassIdentity row={row} />
      <span className={styles.marks}>
        {calls && (
          <span data-tone="warning" title={calls}>
            <ClipboardX aria-hidden="true" />
            {row.lessons.filter((lesson) => !lesson.confirmed).length}
            <span className="sr-only"> {calls}</span>
          </span>
        )}
        {care && (
          <span title={care}>
            <HeartPulse aria-hidden="true" />
            {Number.parseInt(care, 10)}
            <span className="sr-only"> {care}</span>
          </span>
        )}
      </span>
    </button>
  );
}
