import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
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
            aria-label={formatMessage(copyPt.formatHowToRead, title)}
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
  if (series.length === 0) return <p>{copyPt.noStudentsInThisCut}</p>;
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
  if (diff === 0) return copyPt.stableRate;
  if (inRange) return copyPt.withinTheRangeObserved;
  return diff > 0 ? copyPt.highRate : copyPt.rateAtDrop;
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
  if (!last) return <p>{copyPt.noPreviousTurnForComparison}</p>;
  if (!last.base)
    return (
      <p>
        {copyPt.noBasisToCompareWith} {periodLabel(last)}.
      </p>
    );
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
            {copyPt.theHighestRateOfTurnObserved}
          </>
        ) : (
          trendLabel(diff, inRange)
        )}
      </strong>
      <p>
        {diff > 0 ? "+" : ""}
        {numberLabel(diff)} {copyPt.percentagePointsComparedWith} {periodLabel(last)} (
        {percentage(last.exited, last.base)}, {last.exited} {copyPt.of} {last.base}).
        {diff === 0 &&
          current.exited > last.exited &&
          " A contagem subiu na mesma proporção que a base."}
      </p>
      {inRange && min !== max && (
        <p>
          {copyPt.historyOf} {valid[0]!.previous} {copyPt.until2} {last.period} · {numberLabel(min)}
          {copyPt.to} {numberLabel(max)}%.
        </p>
      )}
      <EvidenceNotes last={last} current={current} />
    </div>
  );
}
function EvidenceNotes({ last, current }: { last: Retention; current: Retention }): ReactElement {
  return (
    <>
      {last.pending > 0 && (
        <p>
          {last.pending} {copyPt.noConfirmationOnThePreviousTurn}
        </p>
      )}
      {last.base < SMALL_BASE && last.base !== current.base && (
        <p>
          {copyPt.smallPreviousBaseEachStudentRepresents} {percentage(1, last.base)}.
        </p>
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
        <span>{row.exited === 1 ? copyPt.exit2 : copyPt.exits2}</span>
        <b>
          {percentage(row.exited, row.base)}
          {row.base > 0 && " de saída"}
        </b>
      </div>
      <p>
        {row.base} {row.base === 1 ? copyPt.studentAtTheBase : copyPt.studentsAtTheBase}{" "}
        {copyPt.atTheEndOf} {row.previous}
      </p>
      {row.base > 0 ? (
        <>
          <OutcomeNotes row={row} />
          {hasHistory ? (
            <Comparison current={row} history={history} />
          ) : (
            <p>
              {historyFailed
                ? copyPt.historyReferenceUnavailable
                : copyPt.loadingHistoricalReference}
            </p>
          )}
        </>
      ) : (
        <p>{copyPt.noOriginalStudentsToCalculateTheFee}</p>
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
        <strong>
          {percentage(stayed, row.base)} {copyPt.staying}
        </strong>
        <span>
          {row.transferred}{" "}
          {row.transferred === 1 ? copyPt.internalTransfer : copyPt.internalTransfers}
        </span>
      </div>
      {row.base < SMALL_BASE && (
        <p className={styles.caution}>
          <TriangleAlert aria-hidden="true" />
          {copyPt.smallBaseEachStudentRepresents} {percentage(1, row.base)}.
        </p>
      )}
      {row.pending > 0 && (
        <p className={styles.caution}>
          <TriangleAlert aria-hidden="true" />
          {row.pending} {copyPt.noConfirmationOfStayOrExit}
        </p>
      )}
    </>
  );
}
export function Composition({ row }: { row: Retention }): ReactElement {
  const stayed = row.base - row.exited - row.pending;
  return (
    <>
      <p>
        {copyPt.fromTheBaseOf} {row.previous}
      </p>
      <div className={styles.stayed}>
        {row.base ? (
          <>
            <strong>
              {stayed} {copyPt.of} {row.base}
            </strong>{" "}
            {stayed === 1 ? "permaneceu" : "permaneceram"} {copyPt.in} {row.period}
          </>
        ) : (
          <strong>{copyPt.value0StudentsOfOrigin}</strong>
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
        {row.exited} {row.exited === 1 ? copyPt.exit2 : copyPt.exits2} · {row.pending}{" "}
        {copyPt.noConfirmation2}
      </p>
      <div className={styles.newcomers}>
        <strong>
          {row.entrants} {row.entrants === 1 ? copyPt.newStudent2 : copyPt.newStudents2}
        </strong>{" "}
        {copyPt.in} {row.period}
      </div>
      {row.entrantExits > 0 && (
        <p>
          {copyPt.exitsAmongNewStudentsWithSeparator} {row.entrantExits}
        </p>
      )}
    </>
  );
}
