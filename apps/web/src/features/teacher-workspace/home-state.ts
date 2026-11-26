"use client";

import { trpc, type QueryResult } from "~/lib/trpc";
import type { HomeData, PendingLesson } from "./home-parts";

const REFRESH_MS = 60_000;
export type HomeState = {
  home: QueryResult<HomeData>;
  pending: QueryResult<PendingLesson[]>;
  firstName: string | undefined;
};

export function useTeacherHome(): HomeState {
  const home = trpc.teacherWorkspace.home.useQuery(undefined, {
    refetchOnMount: "always",
    refetchInterval: REFRESH_MS,
  });
  const pending = trpc.teacherWorkspace.pending.useQuery(undefined, {
    refetchOnMount: "always",
    refetchInterval: REFRESH_MS,
  });
  const me = trpc.me.useQuery();
  const firstName = (home.data?.teacherName ?? me.data?.name)?.trim().split(/\s+/u)[0];
  return {
    home,
    pending,
    firstName,
  };
}
