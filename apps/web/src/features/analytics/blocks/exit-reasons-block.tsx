"use client";

import type { RouterOutputs } from "@lazuli/api";
import { exitRiskReasonLabels } from "@lazuli/validators";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { formationUrl } from "~/features/class-formation/links";
import { LIVE_READ } from "../cards/retention-state";
import { Block, type Placed } from "./block";
import styles from "./blocks.module.css";
import { RankBars } from "./charts/rank-bars";
import { people } from "./format";
import { EXIT_REASONS } from "./metas";
import { unsettled } from "./money-blocks";
import { readOf } from "./use-money";

type ExitReasons = RouterOutputs["dashboard"]["exitReasons"];
type ExitGroup = ExitReasons["leaving"];

/** Why students leave: its own read, so it neither waits for the forecast nor fails with it. */
export function useExitReasonsBlock(): Placed {
  const query = trpc.dashboard.exitReasons.useQuery(undefined, LIVE_READ);
  if (!query.data) return unsettled(EXIT_REASONS, readOf(query));
  return exitReasonsPlaced(query.data);
}

export function exitReasonsPlaced({ leaving, atRisk, semesterId }: ExitReasons): Placed {
  // One scale for both groups: the same length is the same number of students.
  const max = Math.max(
    ...[...leaving.reasons, ...atRisk.reasons].map(({ students }) => students),
    0,
  );
  const formation = formationUrl(semesterId ? { semestre: semesterId } : {});
  if (leaving.total + atRisk.total === 0)
    return {
      id: EXIT_REASONS.id,
      quiet: {
        id: EXIT_REASONS.id,
        text: copyPt.exitReasonsNothing,
        action: copyPt.exitReasonsRecord,
        href: formation,
      },
    };
  return {
    id: EXIT_REASONS.id,
    card: (
      <Block href={formation} meta={EXIT_REASONS}>
        <div className={styles.reasonGroups}>
          <Reasons
            group={leaving}
            max={max}
            none={copyPt.exitReasonsNobodyLeaving}
            title={copyPt.exitReasonsLeaving}
          />
          <Reasons
            group={atRisk}
            max={max}
            none={copyPt.exitReasonsNobodyAtRisk}
            title={copyPt.exitReasonsAtRisk}
          />
        </div>
      </Block>
    ),
  };
}

function Reasons({
  group,
  max,
  title,
  none,
}: {
  group: ExitGroup;
  max: number;
  title: string;
  none: string;
}): ReactElement {
  return (
    <section aria-label={title} className={styles.reasonGroup}>
      <h3>
        {title}
        {group.total > 0 ? <strong>{people(group.total)}</strong> : null}
      </h3>
      <ReasonBars group={group} max={max} none={none} title={title} />
    </section>
  );
}

function ReasonBars({
  group,
  max,
  title,
  none,
}: {
  group: ExitGroup;
  max: number;
  title: string;
  none: string;
}): ReactElement {
  if (group.total === 0) return <p>{none}</p>;
  // One bar saying "no reason" would be a chart of nothing.
  if (group.reasons.every(({ reason }) => reason === null))
    return (
      <p>
        {group.total === 1
          ? copyPt.exitReasonsMissingOne
          : formatMessage(copyPt.exitReasonsMissing, people(group.total))}
      </p>
    );
  return (
    <RankBars
      label={title}
      max={max}
      rows={group.reasons.map(({ reason, students }) => ({
        key: reason ?? "none",
        label: reason ? exitRiskReasonLabels[reason] : copyPt.exitReasonsNotGiven,
        size: students,
        value: people(students),
        tone: reason ? "spent" : "quiet",
      }))}
    />
  );
}
