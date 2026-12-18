import { resolveSemesterId } from "@lazuli/domain";

import { toDateOnlySaoPaulo } from "~/lib/format";
import { trpc, type QueryResult } from "~/lib/trpc";
import { useLocation, type Place } from "./location";
import type { Board } from "./model";

export type Central = {
  /** Empty while the semesters load, and when there is none to prepare. */
  semesterId: string;
  place: Place;
  board: Board | undefined;
  query: QueryResult<Board>;
  /** The semesters arrived and none of them can be prepared. */
  without: boolean;
  failed: boolean;
  retry: () => void;
};

/**
 * The semester in the address, or the next one. Once it starts, it is still the one shown.
 * `recordId` is the room or the proposal on screen: opened without a semester, it tells its own.
 */
export function useCentral(recordId?: string): Central {
  const { semester, filter } = useLocation();
  const lost = !semester && recordId !== undefined;
  const located = trpc.semesterOrganization.central.locate.useQuery(
    { id: recordId ?? "" },
    { enabled: lost, retry: false, staleTime: Infinity },
  );
  const locating = lost && located.isPending;
  const periods = trpc.semesterOrganization.semesters.useQuery();
  const search = { periods: periods.data ?? [], today: toDateOnlySaoPaulo(new Date()) };
  const wanted = semester ?? located.data?.semesterId ?? "proximo";
  const semesterId = locating
    ? ""
    : resolveSemesterId({ ...search, selectedPeriod: wanted }) ||
      resolveSemesterId({ ...search, selectedPeriod: "" });
  const query = trpc.semesterOrganization.central.board.useQuery(
    { semesterId },
    { enabled: semesterId !== "" },
  );
  return {
    semesterId,
    // The way to any other page keeps the semester, whoever opened this one without it.
    place: { semester: semesterId || semester, filter },
    board: query.data,
    query,
    without: periods.isSuccess && !locating && semesterId === "",
    failed: periods.isError || (query.isError && !query.data),
    retry: () => void (periods.isError ? periods.refetch() : query.refetch()),
  };
}
