"use client";

import { useState } from "react";

import { atRisk } from "~/features/class-organization/formation-calendar";
import { trpc } from "~/lib/trpc";

import type { HomeGroup } from "../admin-home/home-parts";
import {
  formationRow,
  homeItemRow,
  lessonRow,
  overdueRow,
  type PendingRow,
} from "../admin-home/home-pending-rows";

/*
 * Every case of one Pendências group, read while the group is open. `dashboard.pendingWork` brings
 * only the first cases; the rest come from the queue's own procedures, each with its own
 * permission, so a group never reaches further than the server already allows the person.
 */

/** The server caps a page of cases at 12. */
export const CASES_PAGE = 12;
const REFRESH_MS = 60_000;

/** Where a group's cases come from. */
export type CaseSource =
  | { type: "overdue" }
  | { type: "formation"; semesterId: string }
  | { type: "lessons" }
  | { type: "pages"; kind: HomeGroup["kind"]; today: string };

export type CasesState = {
  rows: PendingRow[];
  /** "loading" and "error" are about the first page; later pages report through `more`. */
  status: "loading" | "error" | "ready";
  more: "idle" | "loading" | "error";
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
  /** What the group owes in all, where it is money. */
  balanceCents?: number | undefined;
};

type Query = {
  data?: object | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => Promise<object>;
};

const failed = (query: Query): boolean => query.isError && query.data === undefined;

function firstStatus(query: Query | undefined): CasesState["status"] {
  if (!query) return "ready";
  if (failed(query)) return "error";
  return query.data === undefined ? "loading" : "ready";
}

function moreStatus(later: readonly Query[]): CasesState["more"] {
  if (later.some((query) => failed(query))) return "error";
  return later.some((query) => query.data === undefined) ? "loading" : "idle";
}

/** Pages can shift while the list refreshes; a case is shown once. */
function unique(rows: PendingRow[]): PendingRow[] {
  return [...new Map(rows.toReversed().map((row) => [row.id, row])).values()].toReversed();
}

function pagedState(input: {
  queries: readonly Query[];
  rows: PendingRow[];
  hasMore: boolean;
  next: () => void;
}): CasesState {
  const { queries, rows, hasMore, next } = input;
  const settled = queries.every((query) => query.data !== undefined);
  return {
    rows: unique(rows),
    status: firstStatus(queries[0]),
    more: moreStatus(queries.slice(1)),
    hasMore,
    loadMore: () => {
      if (hasMore && settled) next();
    },
    retry: () => {
      for (const query of queries) if (query.isError) void query.refetch();
    },
  };
}

/** The pages of one `dashboard.pending` queue. */
export function usePagedCases(
  { kind, today }: Extract<CaseSource, { type: "pages" }>,
  enabled: boolean,
): CasesState {
  const [pages, setPages] = useState(1);
  const queries = trpc.useQueries((client) =>
    Array.from({ length: pages }, (_page, index) =>
      client.dashboard.pending(
        { kind, page: index + 1, pageSize: CASES_PAGE },
        { enabled, refetchInterval: enabled ? REFRESH_MS : false },
      ),
    ),
  );
  return pagedState({
    queries,
    rows: queries.flatMap((query) =>
      (query.data?.items ?? []).flatMap((item) => homeItemRow(kind, { item, today }) ?? []),
    ),
    hasMore: pages * CASES_PAGE < (queries[0]?.data?.total ?? 0),
    next: () => setPages((current) => current + 1),
  });
}

/** "Aulas sem registro": each teacher's pages in turn. */
export function useLessonCases(enabled: boolean): CasesState {
  const [count, setCount] = useState(1);
  const teachers = trpc.dashboard.pendingLessonSummaries.useQuery(undefined, {
    enabled,
    refetchInterval: enabled ? REFRESH_MS : false,
  });
  const units = (teachers.data ?? []).flatMap(({ teacherId, teacherName, total }) =>
    Array.from({ length: Math.ceil(total / CASES_PAGE) }, (_page, index) => ({
      teacherId,
      teacherName,
      page: index + 1,
    })),
  );
  const asked = units.slice(0, count);
  const queries = trpc.useQueries((client) =>
    asked.map(({ teacherId, page }) =>
      client.dashboard.pendingLessonPage(
        { teacherId, page, pageSize: CASES_PAGE },
        { enabled, refetchInterval: enabled ? REFRESH_MS : false },
      ),
    ),
  );
  const state = pagedState({
    queries,
    rows: queries.flatMap((query, index) =>
      (query.data?.lessons ?? []).map((lesson) =>
        lessonRow(lesson, asked[index]?.teacherName ?? ""),
      ),
    ),
    hasMore: count < units.length,
    next: () => setCount((current) => current + 1),
  });
  if (teachers.data !== undefined) return state;
  return { ...state, status: firstStatus(teachers), retry: () => void teachers.refetch() };
}

function wholeState(query: Query, rows: PendingRow[]): CasesState {
  return {
    rows,
    status: firstStatus(query),
    more: "idle",
    hasMore: false,
    loadMore: () => {},
    retry: () => void query.refetch(),
  };
}

/** Overdue contracts arrive whole, and with them what they add up to. */
export function useOverdueCases(enabled: boolean): CasesState {
  const query = trpc.dashboard.overdueContracts.useQuery(undefined, {
    enabled,
    refetchInterval: enabled ? REFRESH_MS : false,
  });
  return {
    ...wholeState(
      query,
      (query.data ?? []).map((contract) => overdueRow(contract)),
    ),
    balanceCents: query.data?.reduce((sum, contract) => sum + contract.balanceCents, 0),
  };
}

/** Classes of the formation board below their minimum of expected students. */
export function useFormationCases(semesterId: string, enabled: boolean): CasesState {
  const query = trpc.semesterOrganization.detail.useQuery(
    { semesterId },
    { enabled, refetchInterval: enabled ? REFRESH_MS : false },
  );
  const board = query.data;
  const plans = board ? board.plans.filter((plan) => atRisk(board, plan)) : [];
  return wholeState(
    query,
    plans.map((plan) => formationRow(plan, semesterId)),
  );
}
