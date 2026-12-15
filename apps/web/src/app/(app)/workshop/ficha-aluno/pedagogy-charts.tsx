"use client";
import type { ReactElement } from "react";
import { BookOpen, ChartNoAxesColumn, CalendarCheck } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@lazuli/ui";
import { CardEmpty, CardNote, Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter } from "~/features/analytics/meter";
import motion from "~/features/catalog-blocks/motion.module.css";
import { gradeLabel } from "~/features/assessments/shared";
import {
  attendance,
  average,
  CUT,
  effective,
  MIN_ATTENDANCE,
  monthly,
  shortDate,
  type Grade,
  type LessonState,
  type Pedagogy,
} from "./pedagogy-model";
import styles from "./pedagogy.module.css";

export const percent = (value: number): string => `${Math.round(value * 100)}%`;
const oneDecimal = (value: number): string =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const STATE_LABEL: Record<LessonState, string> = {
  present: "Presente",
  absent: "Faltou",
  compensated: "Faltou e compensou",
};

/** Each lesson is a mark: shape and height carry the state, not only the colour. */
export function LessonStrip({ data }: { data: Pedagogy }): ReactElement {
  return (
    <TooltipProvider delay={100}>
      <ol
        className={`${styles.strip} ${motion.stagger}`}
        aria-label="Aulas, da mais antiga à última"
      >
        {data.lessons.map((lesson) => (
          <li key={lesson.date}>
            <Tooltip>
              <TooltipTrigger
                render={<span />}
                className={styles.lesson}
                data-state={lesson.state}
                aria-label={`${shortDate(lesson.date)}: ${STATE_LABEL[lesson.state]}`}
              />
              <TooltipContent>
                {shortDate(lesson.date)} · {STATE_LABEL[lesson.state]}
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ol>
    </TooltipProvider>
  );
}

export function AttendanceBody({ data }: { data: Pedagogy }): ReactElement {
  const { attended, absent, compensated, rate } = attendance(data.lessons);
  const first = data.lessons[0];
  const last = data.lessons.at(-1);
  if (!first || !last)
    return (
      <CardEmpty
        icon={<CalendarCheck aria-hidden="true" />}
        title="Nenhuma aula ainda"
        description="A frequência aparece depois da primeira chamada."
      />
    );
  return (
    <>
      <dl className={cards.stats}>
        <Stat
          lead
          label="Frequência"
          value={rate}
          format={percent}
          detail={
            <span data-alert={rate < MIN_ATTENDANCE || undefined} className={styles.detail}>
              {rate < MIN_ATTENDANCE ? "Abaixo do mínimo de 75%" : "Mínimo de 75%"}
            </span>
          }
        />
        <Stat
          label="Presenças"
          value={attended}
          format={(value) => `${Math.round(value)} de ${data.lessons.length}`}
        />
        <Stat
          label="Faltas"
          value={absent}
          format={(value) => String(Math.round(value))}
          detail={compensated > 0 ? `mais ${compensated} compensada` : undefined}
        />
      </dl>
      {data.lessons.length > 1 && (
        <>
          <div>
            <LessonStrip data={data} />
            <p className={styles.stripEnds}>
              <span>{shortDate(first.date)}</span>
              <span className={styles.stripKey}>
                <i data-state="present" /> Presente <i data-state="compensated" /> Compensada
                <i data-state="absent" /> Falta
              </span>
              <span>{shortDate(last.date)}</span>
            </p>
          </div>
          <Months data={data} />
        </>
      )}
    </>
  );
}

function Months({ data }: { data: Pedagogy }): ReactElement {
  return (
    <ul className={styles.months} aria-label="Frequência por mês">
      {monthly(data.lessons).map(({ month, rate, held }) => (
        <li key={month}>
          <span>{month}</span>
          <Meter value={rate} tone={rate < MIN_ATTENDANCE ? "danger" : "info"} />
          <strong>{percent(rate)}</strong>
          <small>{held} aulas</small>
        </li>
      ))}
    </ul>
  );
}

export function GradesBody({ data }: { data: Pedagogy }): ReactElement {
  const mean = average(data.grades.map((grade) => effective(grade)));
  const classMean = average(data.grades.map((grade) => grade.classAverage));
  if (mean === null)
    return (
      <CardEmpty
        icon={<ChartNoAxesColumn aria-hidden="true" />}
        title="Sem notas neste estágio"
        description="As notas aparecem quando o docente lançar a Unidade 1."
      />
    );
  const below = data.grades.filter((grade) => (effective(grade) ?? CUT) < CUT);
  return (
    <>
      <dl className={cards.stats}>
        <Stat
          lead
          label="Média do aluno"
          value={mean}
          format={oneDecimal}
          detail={
            <span className={styles.detail} data-alert={below.length > 0 || undefined}>
              {below.length > 0
                ? `${below.map((grade) => grade.label).join(" e ")} abaixo de ${CUT}`
                : `Tudo acima do corte de ${CUT}`}
            </span>
          }
        />
        {classMean !== null && (
          <Stat label="Média da turma" value={classMean} format={oneDecimal} />
        )}
      </dl>
      <GradeRows grades={data.grades} />
      {classMean === null ? (
        <CardNote>Aula individual: não há turma para comparar.</CardNote>
      ) : (
        <p className={styles.key}>
          <i className={styles.keyBar} /> Aluno <i className={styles.keyTick} /> Média da turma
        </p>
      )}
    </>
  );
}

function GradeRows({ grades }: { grades: Grade[] }): ReactElement {
  return (
    <ul className={styles.gradeRows}>
      {grades.map((grade) => {
        const value = effective(grade);
        return (
          <li key={grade.id}>
            <span>{grade.label}</span>
            <span className={styles.gradeBar}>
              <Meter value={value === null ? null : value / 100} tone="info" />
              {grade.classAverage !== null && <ClassTick value={grade.classAverage} />}
            </span>
            <strong>{gradeLabel(value)}</strong>
            <small>
              {grade.classAverage === null ? "" : `turma ${gradeLabel(grade.classAverage)}`}
            </small>
          </li>
        );
      })}
    </ul>
  );
}

function ClassTick({ value }: { value: number }): ReactElement {
  return (
    <svg className={styles.tick} viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
      <line x1={value} x2={value} y1="0" y2="10" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Unit 1 → Unit 2: a direction per skill, in words and numbers. */
export function EvolutionBody({ data }: { data: Pedagogy }): ReactElement {
  if (data.grades.every((grade) => grade.unitTwo === null))
    return (
      <CardEmpty
        icon={<ChartNoAxesColumn aria-hidden="true" />}
        title="Ainda não dá para comparar"
        description="A evolução aparece com as notas das duas unidades."
      />
    );
  return (
    <table className={`${cards.table} ${styles.evolution}`}>
      <thead>
        <tr>
          <th scope="col">Competência</th>
          <th scope="col">Unidade 1</th>
          <th scope="col">Unidade 2</th>
          <th scope="col">Mudança</th>
        </tr>
      </thead>
      <tbody>
        {data.grades.map((grade) => (
          <tr key={grade.id}>
            <th scope="row">{grade.label}</th>
            <td>{gradeLabel(grade.unitOne)}</td>
            <td>
              <strong>{gradeLabel(grade.unitTwo)}</strong>
            </td>
            <td>
              <Change from={grade.unitOne} to={grade.unitTwo} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Change({ from, to }: { from: number | null; to: number | null }): ReactElement {
  if (from === null || to === null) return <span className={cards.missing}>falta nota</span>;
  const delta = Math.round(to - from);
  if (delta === 0) return <span>igual</span>;
  return (
    <span className={styles.change} data-down={delta < 0 || undefined}>
      {delta > 0 ? `▲ subiu ${delta}` : `▼ caiu ${-delta}`}
    </span>
  );
}

export function StageBody({ data }: { data: Pedagogy }): ReactElement {
  const { stage } = data;
  const total = stage.given + stage.remaining;
  return (
    <>
      <dl className={cards.stats}>
        <Stat
          lead
          label="Aulas dadas"
          value={stage.given}
          format={(value) => `${Math.round(value)} de ${total}`}
          detail={`Previsão de término: ${stage.endsOn}`}
        />
      </dl>
      <Meter value={stage.given / total} label={`${stage.given} de ${total} aulas dadas`} />
      <dl className={styles.stageFacts}>
        <div>
          <dt>Último conteúdo</dt>
          <dd>
            {stage.latest
              ? `${stage.latest.text} (${stage.latest.date})`
              : "Nenhum registro de aula ainda"}
          </dd>
        </div>
        <div>
          <dt>Antes deste</dt>
          <dd>
            {stage.previous.length > 0
              ? stage.previous.map((item) => `${item.name}, ${item.period}`).join("; ")
              : "Primeiro estágio na escola"}
          </dd>
        </div>
      </dl>
    </>
  );
}
export const StageIcon = BookOpen;
