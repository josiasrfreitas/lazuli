"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { BookOpen } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import type { QueryResult } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import styles from "./class-page.module.css";

export type ClassProgressQuery = QueryResult<RouterOutputs["classRecords"]["progress"]>;
type Props = { query: ClassProgressQuery; personalized: boolean };
type LatestProgress = RouterOutputs["classRecords"]["progress"]["latest"];

export function ClassStageProgress({ query, personalized }: Props): ReactElement {
  return (
    <section className={styles.occupancy} aria-label={copyPt.lastContent}>
      <h3 className="flex items-center gap-2 text-caption text-muted-foreground">
        <BookOpen aria-hidden="true" className="size-4 shrink-0" />
        {copyPt.lastContent}
      </h3>
      <StageProgressContent
        pending={query.isPending}
        error={query.isError}
        latest={query.data?.latest}
        personalized={personalized}
        onRetry={() => void query.refetch()}
      />
    </section>
  );
}

function StageProgressContent({
  pending,
  error,
  latest,
  personalized,
  onRetry,
}: {
  pending: boolean;
  error: boolean;
  latest: LatestProgress | undefined;
  personalized: boolean;
  onRetry: () => void;
}): ReactElement {
  if (pending) {
    return (
      <div role="status">
        <InlineSkeleton className="h-8 w-24" />
        <span className="sr-only">{copyPt.loadingLastContent}</span>
      </div>
    );
  }
  if (error) {
    return (
      <>
        <p className="text-caption text-muted-foreground">{copyPt.unavailableContent}</p>
        <Button variant="link" size="inline" onClick={onRetry}>
          {copyPt.tryAgain2}
        </Button>
      </>
    );
  }
  if (personalized) {
    return <p className="text-sm text-muted-foreground">{copyPt.individualJourneys}</p>;
  }
  return <LatestStageProgress latest={latest} />;
}

function LatestStageProgress({ latest }: { latest: LatestProgress | undefined }): ReactElement {
  return (
    <>
      <p className={styles.occupancyValue}>
        {latest ? (
          <>
            <span>{copyPt.page}</span> {latest.page}
          </>
        ) : (
          "—"
        )}
      </p>
      <p className="text-caption text-muted-foreground" title={latest?.reference ?? undefined}>
        {latest
          ? formatMessage(copyPt.formatLessonOn, formatDateOnlyBR(latest.date))
          : copyPt.noPagesRegistered}
      </p>
    </>
  );
}
