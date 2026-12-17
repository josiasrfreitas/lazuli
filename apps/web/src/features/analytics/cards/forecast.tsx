"use client";

import { Badge } from "@lazuli/ui/components/badge";
import { cn } from "@lazuli/ui/lib/utils";
import { CalendarClock } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { formatDateOnlyBR } from "~/lib/format";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import motion from "../../catalog-blocks/motion.module.css";
import { CardEmpty, CardNote, Stat, integer } from "../card-frame";
import styles from "../cards.module.css";
import { Split, toneClass, type Tone } from "../meter";
import type { RetentionState } from "./retention-state";

type ForecastState = Extract<RetentionState, { kind: "forecast" }>;
type Counts = ForecastState["counts"];

/** The balance, in the order it is worked out: today − leaving + new = expected. */
function Balance({ next, counts }: Omit<ForecastState, "kind" | "from" | "past">): ReactElement {
  return (
    <dl className={styles.stats}>
      <Stat
        detail={formatMessage(copyPt.analyticsForecastTodayDetail, next.period)}
        format={integer}
        label={copyPt.analyticsForecastToday}
        value={counts.base}
      />
      <Stat
        format={(value) => `− ${integer(value)}`}
        label={copyPt.analyticsForecastLeaving}
        value={counts.leaving}
      />
      <Stat
        format={(value) => `+ ${integer(value)}`}
        label={copyPt.analyticsForecastEntrants}
        value={counts.entrants}
      />
      <Stat
        format={(value) => `= ${integer(value)}`}
        label={formatMessage(copyPt.analyticsForecastTotal, next.period)}
        lead
        value={expected(counts)}
      />
    </dl>
  );
}

const expected = ({ base, leaving, entrants }: Counts): number => base - leaving + entrants;

function undecidedNote(counts: Counts): string {
  const total = integer(expected(counts));
  return counts.undecided === 1
    ? formatMessage(copyPt.analyticsForecastUndecidedNoteOne, total)
    : formatMessage(copyPt.analyticsForecastUndecidedNote, integer(counts.undecided), total);
}

/** Who continues into the next semester by the plan so far: always marked as a forecast. */
export function Forecast({
  from,
  next,
  counts,
}: Omit<ForecastState, "kind" | "past">): ReactElement {
  const parts: { key: string; label: string; value: number; tone: Tone; href?: string }[] = [
    {
      key: "staying",
      label: copyPt.analyticsForecastStaying,
      value: counts.staying,
      tone: "info",
    },
    {
      key: "leaving",
      label: copyPt.analyticsForecastLeaving,
      value: counts.leaving,
      tone: "warning",
    },
    {
      key: "undecided",
      label: copyPt.tbd,
      value: counts.undecided,
      tone: "muted",
      href: `/turmas/formacao?semestre=${next.id}`,
    },
  ];
  return (
    <div className={cn(styles.fill, motion.enter)}>
      <p className={styles.forecastTag}>
        <Badge variant="info">{copyPt.analyticsForecast}</Badge>
        <strong>{`${from} → ${next.period}`}</strong>
        <span>{formatMessage(copyPt.formatStartsOn2, formatDateOnlyBR(next.start))}</span>
      </p>
      <Balance counts={counts} next={next} />
      <div className={styles.forecastSplit}>
        <Split
          label={formatMessage(
            copyPt.analyticsForecastSplit,
            integer(counts.staying),
            integer(counts.leaving),
            integer(counts.undecided),
            integer(counts.base),
          )}
          segments={parts}
        />
      </div>
      <dl className={cn(styles.legendList, styles.forecastLegend)}>
        {parts.map(({ key, label, value, tone, href }) => (
          <div className={toneClass(tone)} key={key}>
            <dt>{href && value > 0 ? <Link href={href}>{label}</Link> : label}</dt>
            <dd>{integer(value)}</dd>
          </div>
        ))}
      </dl>
      {counts.undecided > 0 ? <CardNote>{undecidedNote(counts)}</CardNote> : null}
    </div>
  );
}

/** What is missing before there is anything to forecast or compare. */
export function ForecastMessage({
  state,
}: {
  state: Extract<RetentionState, { kind: "starts" | "unregistered" | "first" }>;
}): ReactElement {
  const icon = <CalendarClock aria-hidden="true" />;
  if (state.kind === "starts")
    return (
      <CardEmpty
        description={formatMessage(copyPt.analyticsRetentionStartsDescription, state.next.period)}
        icon={icon}
        title={formatMessage(
          copyPt.analyticsRetentionStartsTitle,
          formatDateOnlyBR(state.next.start),
        )}
      />
    );
  if (state.kind === "first")
    return (
      <CardEmpty
        icon={icon}
        title={formatMessage(copyPt.analyticsRetentionFirstTitle, state.period)}
      />
    );
  return (
    <CardEmpty
      description={copyPt.analyticsRetentionRegisterDescription}
      icon={icon}
      title={copyPt.analyticsRetentionRegisterTitle}
    />
  );
}
