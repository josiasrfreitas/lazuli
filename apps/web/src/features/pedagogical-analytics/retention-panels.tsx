import { useId, useState, type ReactElement, type ReactNode } from "react";
import { Button, Tooltip, TooltipTrigger, TooltipContent } from "@lazuli/ui";
import { CircleHelp, TrendingUp, TriangleAlert } from "lucide-react";
import type { Series } from "./retention-data";
import { numberLabel, percentage, periodLabel, rate, type Retention } from "./model";
import styles from "./pedagogical.module.css";

export function Card({
  title,
  help,
  lead,
  children,
}: {
  title: string;
  help: string;
  lead?: boolean;
  children: ReactNode;
}): ReactElement {
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  return (
    <section className={lead ? styles.lead : styles.panel}>
      <header className={styles.cardHeading}>
        <h2>{title}</h2>
        <Tooltip open={open} onOpenChange={setOpen}>
          <TooltipTrigger
            render={<Button size="icon-sm" variant="ghost" />}
            aria-describedby={open ? descriptionId : undefined}
            closeOnClick={false}
            onClick={() => setOpen(true)}
            aria-label={`Como ler • ${title}`}
          >
            <CircleHelp aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent role="tooltip" id={descriptionId}>
            {help}
          </TooltipContent>
        </Tooltip>
      </header>
      {children}
    </section>
  );
}
export function Columns({
  series,
  children,
  grouped,
}: {
  series: Series[];
  children: (item: Series) => ReactNode;
  grouped: boolean;
}): ReactElement {
  if (series.length === 0) return <p>Nenhum aluno neste recorte.</p>;
  return (
    <div className={styles.columns}>
      {series.map((item) => (
        <div className={styles.column} key={item.groupId}>
          {grouped && <h3>{item.label}</h3>}
          {children(item)}
        </div>
      ))}
    </div>
  );
}

const SMALL_BASE = 10;
function trendLabel(diff: number, inRange: boolean): string {
  if (diff === 0) return "Taxa estável";
  if (inRange) return "Dentro da faixa observada";
  return diff > 0 ? "Taxa em alta" : "Taxa em queda";
}
function notableRise({ current, last }: { current: Retention; last: Retention }): boolean {
  const smallerBase = Math.min(current.base, last.base);
  // With a common denominator, one pupil in the smaller cohort is the larger base.
  const difference = current.exited * last.base - last.exited * current.base;
  return (
    smallerBase >= SMALL_BASE &&
    !current.pending &&
    !last.pending &&
    difference > Math.max(current.base, last.base)
  );
}
function Comparison({ current, history }: Pick<Series, "current" | "history">): ReactElement {
  const prior = history.slice(
    0,
    history.findIndex((row) => row.id === current.id),
  );
  const last = prior.at(-1);
  if (!last) return <p>Sem virada anterior para comparação.</p>;
  if (!last.base) return <p>Sem base para comparar com {periodLabel(last)}.</p>;
  return <ObservedComparison current={current} last={last} prior={prior} />;
}
function ObservedComparison({
  current,
  last,
  prior,
}: {
  current: Retention;
  last: Retention;
  prior: Retention[];
}): ReactElement {
  const observed = rate(current.exited, current.base)!;
  const diff = observed - rate(last.exited, last.base)!;
  const valid = prior.filter((row) => row.base > 0);
  const rates = valid.map((row) => rate(row.exited, row.base)!);
  const min = Math.min(...rates),
    max = Math.max(...rates);
  const high = observed > max && notableRise({ current, last });
  const inRange = observed >= min && observed <= max;
  return (
    <div className={styles.comparison} data-high={high}>
      <strong>
        {high ? (
          <>
            <TrendingUp aria-hidden="true" />
            Maior taxa das viradas observadas
          </>
        ) : (
          trendLabel(diff, inRange)
        )}
      </strong>
      <p>
        {diff > 0 ? "+" : ""}
        {numberLabel(diff)} p.p. em relação a {periodLabel(last)} (
        {percentage(last.exited, last.base)}, {last.exited} de {last.base}).
        {diff === 0 &&
          current.exited > last.exited &&
          " A contagem subiu na mesma proporção que a base."}
      </p>
      {inRange && min !== max && (
        <p>
          Histórico de {valid[0]!.previous} até {last.period} · {numberLabel(min)}% a{" "}
          {numberLabel(max)}%.
        </p>
      )}
      <EvidenceNotes last={last} current={current} />
    </div>
  );
}
function EvidenceNotes({ last, current }: { last: Retention; current: Retention }): ReactElement {
  return (
    <>
      {last.pending > 0 && <p>{last.pending} sem confirmação na virada anterior.</p>}
      {last.base < SMALL_BASE && last.base !== current.base && (
        <p>Base anterior pequena · cada aluno representa {percentage(1, last.base)}.</p>
      )}
    </>
  );
}
export function Departure({
  item,
  hasHistory,
  historyFailed,
}: {
  item: Series;
  hasHistory: boolean;
  historyFailed: boolean;
}): ReactElement {
  const { current: row, history } = item;
  return (
    <>
      <div className={styles.departureValue}>
        <strong className={styles.loss}>{row.base ? row.exited : "—"}</strong>
        <span>{row.exited === 1 ? "saída" : "saídas"}</span>
        <b>
          {percentage(row.exited, row.base)}
          {row.base > 0 && " de saída"}
        </b>
      </div>
      <p>
        {row.base} {row.base === 1 ? "aluno na base" : "alunos na base"} no fim de {row.previous}
      </p>
      {row.base > 0 ? (
        <>
          <OutcomeNotes row={row} />
          {hasHistory ? (
            <Comparison current={row} history={history} />
          ) : (
            <p>
              {historyFailed
                ? "Referência histórica indisponível."
                : "Carregando a referência histórica…"}
            </p>
          )}
        </>
      ) : (
        <p>Sem alunos de origem para calcular a taxa.</p>
      )}
    </>
  );
}
function OutcomeNotes({ row }: { row: Retention }): ReactElement {
  const stayed = row.base - row.exited - row.pending;
  return (
    <>
      {" "}
      <div className={styles.foot}>
        <strong>{percentage(stayed, row.base)} de permanência</strong>
        <span>
          {row.transferred}{" "}
          {row.transferred === 1 ? "transferência interna" : "transferências internas"}
        </span>
      </div>
      {row.base < SMALL_BASE && (
        <p className={styles.caution}>
          <TriangleAlert aria-hidden="true" />
          Base pequena · cada aluno representa {percentage(1, row.base)}.
        </p>
      )}
      {row.pending > 0 && (
        <p className={styles.caution}>
          <TriangleAlert aria-hidden="true" />
          {row.pending} sem confirmação de permanência ou saída.
        </p>
      )}
    </>
  );
}
export function Composition({ row }: { row: Retention }): ReactElement {
  const stayed = row.base - row.exited - row.pending;
  return (
    <>
      <p>Da base de {row.previous}</p>
      <div className={styles.stayed}>
        {row.base ? (
          <>
            <strong>
              {stayed} de {row.base}
            </strong>{" "}
            {stayed === 1 ? "permaneceu" : "permaneceram"} em {row.period}
          </>
        ) : (
          <strong>0 alunos de origem</strong>
        )}
      </div>
      {row.base > 0 && (
        <svg
          className={styles.composition}
          viewBox="0 0 100 8"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect width="100" height="8" fill="var(--muted)" />
          <rect width={rate(stayed, row.base)!} height="8" fill="var(--analytics-retained)" />
          <rect
            x={rate(stayed, row.base)!}
            width={rate(row.exited, row.base)!}
            height="8"
            fill="var(--analytics-exits)"
          />
        </svg>
      )}
      <p>
        {row.exited} {row.exited === 1 ? "saída" : "saídas"} · {row.pending} sem confirmação
      </p>
      <div className={styles.newcomers}>
        <strong>
          {row.entrants} {row.entrants === 1 ? "novo aluno" : "novos alunos"}
        </strong>{" "}
        em {row.period}
      </div>
      {row.entrantExits > 0 && <p>Saídas entre os novos alunos · {row.entrantExits}</p>}
    </>
  );
}
