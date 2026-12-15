"use client";
import type { ReactElement } from "react";
import {
  Badge,
  Button,
  InlineSkeleton,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@lazuli/ui";
import { studentHealthLevel, type StudentHealthIndicator } from "@lazuli/domain";
import { CardFrame, TweenedValue } from "~/features/analytics/card-frame";
import { Meter, type Tone } from "~/features/analytics/meter";
import { healthFor, scoreParts, type Health, type ScorePart } from "./score-model";
import type { Pedagogy } from "./pedagogy-model";
import styles from "./score.module.css";

/** Same words and variants as "Saúde do vínculo" in the overview. */
const LEVELS = {
  HEALTHY: { label: "Vínculo saudável", variant: "success" },
  ATTENTION: { label: "Requer atenção", variant: "warning" },
  PRIORITY: { label: "Acompanhamento prioritário", variant: "destructive" },
  INSUFFICIENT_DATA: { label: "Em formação", variant: "neutral" },
} as const;
const LABELS: Record<StudentHealthIndicator, string> = {
  attendance: "Frequência",
  grades: "Notas",
  occurrences: "Ocorrências",
  interventions: "Intervenções",
};
const LINKS: Record<StudentHealthIndicator, string> = {
  attendance: "Ver frequência",
  grades: "Ver notas",
  occurrences: "Ver ocorrências",
  interventions: "Ver ocorrências",
};
/** The same bands as the score, so a bar only warns where the score itself would. */
const TONES: Record<keyof typeof LEVELS, Tone> = {
  HEALTHY: "info",
  ATTENTION: "warning",
  PRIORITY: "danger",
  INSUFFICIENT_DATA: "muted",
};
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const whole = (value: number): string => String(Math.round(value));
const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** "Por que o score está assim?": the overview's number, split into parts that add up to it. */
export function ScoreCard({
  data,
  loading,
  onInspect,
}: {
  data: Pedagogy;
  loading: boolean;
  onInspect: (key: StudentHealthIndicator) => void;
}): ReactElement {
  const health = healthFor(data);
  const parts = scoreParts(health);
  return (
    <CardFrame
      card={{
        id: "student.score" as never,
        title: "Por que o score está assim?",
        description: "Os pontos dos indicadores somam o score",
      }}
      period="Semestre atual"
      busy={loading}
      actions={<Cause {...{ parts, health, loading, onInspect }} />}
    >
      <div className={styles.score}>
        <Reading health={health} loading={loading} />
        <TooltipProvider delay={150}>
          <ul className={styles.parts}>
            {parts.map((part) => (
              <Part key={part.key} {...{ part, health, loading }} />
            ))}
          </ul>
        </TooltipProvider>
      </div>
    </CardFrame>
  );
}

function worst(parts: ScorePart[]): ScorePart | undefined {
  const [first] = parts.toSorted((left, right) => right.lost - left.lost);
  return first && first.lost > 0 ? first : undefined;
}

function Reading({ health, loading }: { health: Health; loading: boolean }): ReactElement {
  if (loading)
    return (
      <div className={styles.reading}>
        <InlineSkeleton shape="block" className="h-9 w-24" />
        <InlineSkeleton shape="block" className="h-5 w-28" />
      </div>
    );
  const level = LEVELS[health.level];
  return (
    <div className={styles.reading}>
      <p>
        <strong>
          {health.score === null ? "—" : <TweenedValue value={health.score} format={whole} />}
        </strong>
        <span>/100</span>
      </p>
      <Badge variant={level.variant}>{level.label}</Badge>
    </div>
  );
}

function Part({
  part,
  health,
  loading,
}: {
  part: ScorePart;
  health: Health;
  loading: boolean;
}): ReactElement {
  const { key, score, weight, max, lost } = part;
  const missing = score === null;
  return (
    <li data-missing={missing || undefined}>
      <Tooltip>
        <TooltipTrigger
          render={<button type="button" />}
          className={styles.points}
          disabled={loading}
        >
          <span>{LABELS[key]}</span>
          {loading ? <InlineSkeleton className="w-14" /> : <Points part={part} />}
        </TooltipTrigger>
        <TooltipContent>{calculation(part)}</TooltipContent>
      </Tooltip>
      <Meter
        value={loading || missing ? null : (max - lost) / max}
        tone={TONES[studentHealthLevel(score)]}
      />
      <p className={styles.fact}>
        {loading ? <InlineSkeleton className="w-40 max-w-full" /> : fact(key, health)}
        {!loading && !missing && max !== weight && (
          <small>
            Peso {max}%, era {weight}%
          </small>
        )}
      </p>
    </li>
  );
}

function Points({ part: { score, max, lost } }: { part: ScorePart }): ReactElement {
  if (score === null) return <span>sem dado</span>;
  return (
    <span>
      <strong>
        <TweenedValue value={max - lost} format={whole} />
      </strong>{" "}
      de {max} pontos
    </span>
  );
}

function calculation({ score, weight, max, lost }: ScorePart): string {
  if (score === null) return `Peso de ${weight}%, fora da conta enquanto não há dado`;
  return `Nota ${number.format(score)} · peso ${max}% · ${lost === 0 ? "não tira pontos" : `tira ${plural(lost, "ponto", "pontos")}`}`;
}

function fact(key: StudentHealthIndicator, health: Health): string {
  const { heldSessions, gradeCount, occurrenceCount, accompaniedOccurrences } = health;
  const own = health.indicators.find((row) => row.key === key)?.score ?? null;
  if (key === "attendance")
    return own === null
      ? "Nenhuma chamada confirmada"
      : `${number.format(own)}% de presença em ${plural(heldSessions, "aula", "aulas")}`;
  if (key === "grades")
    return own === null
      ? "Nenhuma nota lançada"
      : `Média de ${plural(gradeCount, "nota lançada", "notas lançadas")}`;
  if (key === "occurrences") {
    if (own === null) return "Conta a partir da primeira aula";
    return occurrenceCount === 0
      ? "Nenhuma em aula"
      : `${plural(occurrenceCount, "registrada", "registradas")} em aula`;
  }
  return occurrenceCount === 0
    ? "Nenhuma ocorrência para acompanhar"
    : `${accompaniedOccurrences} de ${plural(occurrenceCount, "ocorrência acompanhada", "ocorrências acompanhadas")}`;
}

/** What pulls the score down the most, and what is missing when fewer than four indicators count. */
function Cause({
  parts,
  health,
  loading,
  onInspect,
}: {
  parts: ScorePart[];
  health: Health;
  loading: boolean;
  onInspect: (key: StudentHealthIndicator) => void;
}): ReactElement {
  if (loading)
    return (
      <div className={styles.cause}>
        <InlineSkeleton className="w-80 max-w-full" />
      </div>
    );
  if (health.score === null)
    return (
      <div className={styles.cause}>
        <p>O score aparece com a primeira chamada confirmada ou a primeira nota.</p>
      </div>
    );
  const target = worst(parts);
  const missing = parts.filter((part) => part.score === null);
  return (
    <div className={styles.cause}>
      {target ? (
        <p>
          O que mais puxa para baixo:{" "}
          <strong>{LABELS[target.key].toLocaleLowerCase("pt-BR")}</strong>, menos{" "}
          {plural(target.lost, "ponto", "pontos")}.{" "}
          <Button size="inline" variant="text" onClick={() => onInspect(target.key)}>
            {LINKS[target.key]}
          </Button>
        </p>
      ) : (
        <p>Nenhum indicador tira pontos.</p>
      )}
      {missing.length > 0 && (
        <p>
          {parts.length - missing.length} de {parts.length} indicadores. O peso de{" "}
          {missing.map((part) => LABELS[part.key].toLocaleLowerCase("pt-BR")).join(" e ")} foi
          dividido entre os outros.
        </p>
      )}
    </div>
  );
}
