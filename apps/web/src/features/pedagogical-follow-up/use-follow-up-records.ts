import { useMemo } from "react";
import { trpc } from "~/lib/trpc";
import {
  interventionRecord,
  newestFirst,
  occurrenceRecord,
  type FollowUpRecord,
} from "./follow-up-records";
import { KEEP_FAILURE } from "./shared";

type Page = { total: number; pageSize: number };

/**
 * Every record of the student, newest first. The first pages are the ones the record page already
 * asks for; a longer history brings the rest, so the summary counts all of it.
 */
export function useFollowUpRecords(studentId: string): {
  records: FollowUpRecord[] | undefined;
  failed: boolean;
  retry: () => void;
} {
  const input = { studentId, search: "" };
  const occurrences = trpc.occurrences.list.useQuery({ ...input, page: 1 }, KEEP_FAILURE);
  const interventions = trpc.interventions.list.useQuery({ ...input, page: 1 }, KEEP_FAILURE);
  const moreOccurrences = trpc.useQueries((client) =>
    laterPages(occurrences.data).map((page) => client.occurrences.list({ ...input, page })),
  );
  const moreInterventions = trpc.useQueries((client) =>
    laterPages(interventions.data).map((page) => client.interventions.list({ ...input, page })),
  );
  const occurrencePages = [occurrences, ...moreOccurrences];
  const interventionPages = [interventions, ...moreInterventions];
  const queries = [...occurrencePages, ...interventionPages];
  const ready = queries.every((query) => query.data);
  const version = queries.map((query) => query.dataUpdatedAt).join(",");
  const records = useMemo(
    () =>
      ready
        ? newestFirst([
            ...occurrencePages.flatMap((query) => query.data?.rows.map(occurrenceRecord) ?? []),
            ...interventionPages.flatMap((query) => query.data?.rows.map(interventionRecord) ?? []),
          ])
        : undefined,
    // The page arrays are new on every render; the update times say when their rows changed.
    [studentId, ready, version],
  );
  return {
    records,
    failed: !ready && queries.some((query) => query.isError),
    retry: () => {
      for (const query of queries) if (query.isError) void query.refetch();
    },
  };
}

function laterPages(first: Page | undefined): number[] {
  const pages = first ? Math.ceil(first.total / first.pageSize) : 1;
  return Array.from({ length: Math.max(0, pages - 1) }, (_value, index) => index + 2);
}
