"use client";
import { useState } from "react";
import { trpc } from "~/lib/trpc";
import type { TreatmentRow } from "./use-treatment";

type OtherInstallments = {
  rows: TreatmentRow[];
  isError: boolean;
  /** Some student has more than what was read so far. */
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** One more page of every student that has one. */
  fetchNextPage: () => Promise<void>;
  /** Reads again every page already on screen. */
  refetch: () => Promise<TreatmentRow[]>;
};

/**
 * Opened from the table, the form knows the installments ticked there; "others" are the overdue
 * ones of the same students. The server pages them by student, so each one goes on from its own.
 */
export function useOtherInstallments(rows: TreatmentRow[], enabled: boolean): OtherInstallments {
  const [lastPages, setLastPages] = useState<ReadonlyMap<string, number>>(new Map());
  const lastPage = (studentId: string): number => lastPages.get(studentId) ?? 1;
  const students = partyStudents(rows);
  const wanted = students.flatMap((studentId) =>
    Array.from({ length: lastPage(studentId) }, (_page, index) => ({
      studentId,
      cursor: index + 1,
    })),
  );
  const queries = trpc.useQueries((client) =>
    wanted.map((page) => client.finance.treatmentInstallments(page, { enabled, staleTime: 0 })),
  );
  const pages = wanted.map((page, index) => ({ ...page, query: queries.at(index) }));
  const next = pages.flatMap(({ studentId, cursor, query }): [string, number][] => {
    const nextCursor = query?.data?.nextCursor;
    return nextCursor && cursor === lastPage(studentId) ? [[studentId, nextCursor]] : [];
  });
  /** One page after the other: a batch may have many students, each with several pages. */
  const refetchStudent = async (studentId: string): Promise<TreatmentRow[]> => {
    const found: TreatmentRow[] = [];
    for (const page of pages) {
      // Closing the list keeps what was chosen in it, so what was asked for is still read again.
      if (page.studentId !== studentId || !(enabled || page.query?.isFetched)) continue;
      const answer = await page.query?.refetch();
      found.push(...(answer?.data?.rows ?? []));
    }
    return found;
  };
  return {
    rows: queries.flatMap((query) => query.data?.rows ?? []),
    isError: queries.some((query) => query.isError),
    hasNextPage: next.length > 0,
    isFetchingNextPage: queries.some((query) => query.isLoading),
    fetchNextPage: async () => {
      setLastPages((current) => new Map([...current, ...next]));
      await Promise.resolve();
    },
    refetch: async () => {
      const found = await Promise.all(students.map((studentId) => refetchStudent(studentId)));
      return found.flat();
    },
  };
}

/** A party is its students' ids joined by ":"; a sale without students is keyed by its payer. */
function partyStudents(rows: TreatmentRow[]): string[] {
  const keys = rows.map((row) => row.party.key).filter((key) => !key.startsWith("payer:"));
  return [...new Set(keys.flatMap((key) => key.split(":")))];
}
