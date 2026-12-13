"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { createContext, useContext, type ReactElement, type ReactNode } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";

const LEVELS = {
  HEALTHY: { label: copyPt.healthyLink, variant: "success" },
  ATTENTION: { label: copyPt.needsAttention3, variant: "warning" },
  PRIORITY: { label: copyPt.priorityMonitoring, variant: "destructive" },
  INSUFFICIENT_DATA: { label: copyPt.notEnoughData, variant: "neutral" },
} as const;

type Score = RouterOutputs["students"]["healthBatch"][number];
type ScoresState = { rows: Score[]; pending: boolean };
const ScoresContext = createContext<ScoresState>({ rows: [], pending: false });

export function StudentScores({
  ids,
  children,
}: {
  ids: string[];
  children: ReactNode;
}): ReactElement {
  const query = trpc.students.healthBatch.useQuery(
    { ids: [...new Set(ids)].toSorted() },
    { enabled: ids.length > 0 },
  );
  return (
    <ScoresContext value={{ rows: query.data ?? [], pending: ids.length > 0 && query.isPending }}>
      {children}
    </ScoresContext>
  );
}

export function StudentScore({ studentId }: { studentId: string }): ReactElement {
  const { rows, pending } = useContext(ScoresContext);
  if (pending) return <InlineSkeleton className="h-4 w-8" aria-label={copyPt.loadingScore} />;
  const score = rows.find((row) => row.studentId === studentId);
  if (!score) return <span title={copyPt.scoreUnavailable}>—</span>;
  const level = LEVELS[score.level];
  return (
    <span title={formatMessage(copyPt.formatEnrollmentHealth, level.label)}>
      <Badge variant={level.variant}>
        <span
          aria-label={
            score.score === null
              ? level.label
              : formatMessage(copyPt.formatScoreOutOf100, score.score)
          }
        >
          {score.score ?? "—"}
        </span>
      </Badge>
    </span>
  );
}
