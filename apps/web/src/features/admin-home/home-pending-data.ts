"use client";
import { useState } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { atRisk } from "~/features/class-organization/formation-calendar";
import { resolveSemesterId } from "~/features/class-organization/page-model";
import { dateOnly } from "~/features/class-organization/shared";
import { trpc } from "~/lib/trpc";
import type { HomeGroup } from "./home-parts";
import { homeItemRow, lessonRow, type FormationPlan, type PendingRow } from "./home-pending-rows";

/** The API caps a pending page at 12 rows; the panel asks for the next page near its end. */
export const PENDING_PAGE_SIZE = 12;
export const PENDING_REFRESH_MS = 60_000;

/** Rows of one group as the detail panel needs them, whatever the source. */
export type PendingRowsState = {
  rows: PendingRow[];
  total: number;
  /** "loading" and "error" refer to the first page; later pages report through `more`. */
  status: "loading" | "error" | "ready";
  more: "idle" | "loading" | "error";
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
};

type Query = {
  data?: object | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => Promise<object>;
};

function pagedState<T extends Query>(input: {
  queries: T[];
  rows: PendingRow[];
  total: number;
  hasMore: boolean;
  next: () => void;
}): PendingRowsState {
  const { queries, rows, total, hasMore, next } = input;
  const first = queries[0];
  const later = queries.slice(1);
  const settled = queries.every((query) => query.data !== undefined);
  const failed = (query: T): boolean => query.isError && query.data === undefined;
  let status: PendingRowsState["status"] = "ready";
  if (!first || (first.isPending && first.data === undefined)) status = "loading";
  if (first && failed(first)) status = "error";
  let more: PendingRowsState["more"] = "idle";
  if (later.some((query) => query.isPending && !query.isError)) more = "loading";
  if (later.some((query) => failed(query))) more = "error";
  return {
    rows: unique(rows),
    total,
    status,
    more,
    hasMore,
    loadMore: () => {
      if (hasMore && settled) next();
    },
    retry: () => {
      for (const query of queries) if (query.isError) void query.refetch();
    },
  };
}

/** Pages can shift while the list refreshes; a case is shown once. */
function unique(rows: PendingRow[]): PendingRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.id) && Boolean(seen.add(row.id)));
}

/** Infinite pages of one `dashboard.pending` queue, fetched and refreshed only while open. */
export function usePendingPages({
  kind,
  today,
  enabled,
}: {
  kind: HomeGroup["kind"];
  today: string;
  enabled: boolean;
}): PendingRowsState {
  const [pages, setPages] = useState(1);
  const queries = trpc.useQueries((client) =>
    Array.from({ length: pages }, (_value, index) =>
      client.dashboard.pending(
        { kind, page: index + 1, pageSize: PENDING_PAGE_SIZE },
        { enabled, refetchInterval: enabled ? PENDING_REFRESH_MS : false },
      ),
    ),
  );
  const total = queries[0]?.data?.total ?? 0;
  const rows = queries.flatMap((query) =>
    (query.data?.items ?? []).flatMap((item) => homeItemRow(kind, { item, today }) ?? []),
  );
  return pagedState({
    queries,
    rows,
    total,
    hasMore: pages * PENDING_PAGE_SIZE < total,
    next: () => setPages((current) => current + 1),
  });
}

type Teacher = RouterOutputs["dashboard"]["pendingLessonSummaries"][number];

/** One "Aulas sem registro" list: each teacher's pages in turn, as the panel scrolls. */
export function useLessonPages(teachers: Teacher[], enabled: boolean): PendingRowsState {
  const [count, setCount] = useState(1);
  const units = teachers.flatMap((teacher) =>
    Array.from({ length: Math.ceil(teacher.total / PENDING_PAGE_SIZE) }, (_value, index) => ({
      teacherId: teacher.teacherId,
      teacherName: teacher.teacherName,
      page: index + 1,
    })),
  );
  const loaded = units.slice(0, count);
  const queries = trpc.useQueries((client) =>
    loaded.map((unit) =>
      client.dashboard.pendingLessonPage(
        { teacherId: unit.teacherId, page: unit.page, pageSize: PENDING_PAGE_SIZE },
        { enabled },
      ),
    ),
  );
  const rows = queries.flatMap((query, index) =>
    (query.data?.lessons ?? []).map((lesson) =>
      lessonRow(lesson, loaded[index]?.teacherName ?? "Docente não atribuído"),
    ),
  );
  return pagedState({
    queries,
    rows,
    total: teachers.reduce((sum, teacher) => sum + teacher.total, 0),
    hasMore: count < units.length,
    next: () => setCount((current) => current + 1),
  });
}

/** A list that arrives whole (overdue contracts, classes at risk). */
export function staticRows(input: {
  rows: PendingRow[];
  pending: boolean;
  error: boolean;
  retry: () => void;
}): PendingRowsState {
  let status: PendingRowsState["status"] = "ready";
  if (input.pending) status = "loading";
  if (input.error && input.rows.length === 0) status = "error";
  return {
    rows: input.rows,
    total: input.rows.length,
    status,
    more: "idle",
    hasMore: false,
    loadMore: () => null,
    retry: input.retry,
  };
}

export type FormationRisk = {
  plans: FormationPlan[];
  semesterId: string;
  pending: boolean;
  failed: boolean;
  retry: () => void;
};

type Board = RouterOutputs["semesterOrganization"]["detail"];

function plansAtRisk(data: Board | undefined, today: string | undefined): FormationRisk["plans"] {
  if (!data || !today || dateOnly(data.semester.endDate) < today) return [];
  return data.plans.filter((plan) => atRisk(data, plan));
}

/** Classes of the current formation board still below their minimum of expected students. */
export function useFormationRisk(today: string | undefined): FormationRisk {
  const periods = trpc.semesterOrganization.semesters.useQuery(undefined, {
    enabled: Boolean(today),
  });
  const semesterId = today
    ? resolveSemesterId({ selectedPeriod: "", periods: periods.data ?? [], today })
    : "";
  const semester = periods.data?.find((period) => period.id === semesterId);
  const enabled = Boolean(today && semester && dateOnly(semester.endDate) >= today);
  const board = trpc.semesterOrganization.detail.useQuery(
    { semesterId },
    { enabled, refetchInterval: PENDING_REFRESH_MS },
  );
  return {
    plans: plansAtRisk(board.data, today),
    semesterId,
    pending: periods.isPending || (enabled && board.isPending),
    failed: periods.isError || board.isError,
    retry: () => void (periods.isError ? periods.refetch() : board.refetch()),
  };
}
