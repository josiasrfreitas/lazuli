"use client";
import type { ReactElement } from "react";
import { Badge, Button, InlineSkeleton } from "@lazuli/ui";
import type { StudentHealthIndicator } from "@lazuli/domain";
import { CardFrame, TweenedValue } from "~/features/analytics/card-frame";
import { Meter } from "~/features/analytics/meter";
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
    >
      <div className={styles.score}>
        <Reading health={health} loading={loading} />
        <ul className={styles.parts}>
          {parts.map((part) => (
            <Part key={part.key} {...{ part, health, loading }} heaviest={worst(parts)?.key} />
          ))}
        </ul>
      </div>
      <Cause {...{ parts, health, loading, onInspect }} />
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
  heaviest,
}: {
  part: ScorePart;
  health: Health;
  loading: boolean;
  heaviest: StudentHealthIndicator | undefined;
}): ReactElement {
  const { key, score, max, lost } = part;
  const missing = score === null;
  return (
    <li data-missing={missing || undefined}>
      <p className={styles.points}>
        <span>{LABELS[key]}</span>
        {loading ? (
          <InlineSkeleton className="w-14" />
        ) : (
          <span>
            {missing ? (
              "sem dado"
            ) : (
              <>
                <strong>
                  <TweenedValue value={max - lost} format={whole} />
                </strong>{" "}
                de {max} pontos
              </>
            )}
          </span>
        )}
      </p>
      <Meter
        value={loading || missing ? null : (max - lost) / max}
        tone={key === heaviest ? "warning" : "info"}
      />
      <p className={styles.fact}>
        {loading ? <InlineSkeleton className="w-40 max-w-full" /> : fact(key, health)}
      </p>
      <p className={styles.grade}>
        {loading ? <InlineSkeleton className="w-32 max-w-full" /> : grade(part)}
      </p>
    </li>
  );
}

function grade({ score, weight, max, lost }: ScorePart): string {
  if (score === null) return `Peso ${weight}%, fora da conta`;
  const moved = max === weight ? "" : ` (era ${weight}%)`;
  return `Nota ${number.format(score)} · peso ${max}%${moved} · ${lost === 0 ? "não tira" : `tira ${lost}`}`;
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
      <p className={styles.cause}>
        <InlineSkeleton className="w-80 max-w-full" />
      </p>
    );
  if (health.score === null)
    return (
      <p className={styles.cause}>
        Ainda não há score. Ele aparece com a primeira chamada confirmada ou a primeira nota.
      </p>
    );
  const target = worst(parts);
  const missing = parts.filter((part) => part.score === null);
  return (
    <p className={styles.cause}>
      {target ? (
        <span>
          O que mais puxa para baixo:{" "}
          <strong>{LABELS[target.key].toLocaleLowerCase("pt-BR")}</strong>, menos{" "}
          {plural(target.lost, "ponto", "pontos")}.{" "}
          <Button size="inline" variant="text" onClick={() => onInspect(target.key)}>
            {LINKS[target.key]}
          </Button>
        </span>
      ) : (
        <span>Nenhum indicador tira pontos.</span>
      )}
      {missing.length > 0 && (
        <span>
          {parts.length - missing.length} de {parts.length} indicadores. O peso de{" "}
          {missing.map((part) => LABELS[part.key].toLocaleLowerCase("pt-BR")).join(" e ")} foi
          dividido entre os outros.
        </span>
      )}
    </p>
  );
}
