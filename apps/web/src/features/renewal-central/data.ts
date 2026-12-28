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

type Shown = { semesterId: string; without: boolean; failed: boolean; reload: () => void };

/** The semester of a record opened without one in the address. */
function useOwnSemester(recordId: string): { own: string; locating: boolean } {
  const enabled = recordId !== "";
  const { data, isPending } = trpc.semesterOrganization.central.locate.useQuery(
    { id: recordId },
    { enabled, retry: false, staleTime: Infinity },
  );
  return { own: data?.semesterId ?? "proximo", locating: enabled && isPending };
}

/** Which semester to show. Empty while it is not known. */
function useSemester(recordId: string): Shown {
  const { semester } = useLocation();
  const { own, locating } = useOwnSemester(semester ? "" : recordId);
  const periods = trpc.semesterOrganization.semesters.useQuery();
  const search = { periods: periods.data ?? [], today: toDateOnlySaoPaulo(new Date()) };
  const wanted = semester ?? own;
  const semesterId = locating
    ? ""
    : resolveSemesterId({ ...search, selectedPeriod: wanted }) ||
      resolveSemesterId({ ...search, selectedPeriod: "" });
  return {
    semesterId,
    without: periods.isSuccess && !locating && semesterId === "",
    failed: periods.isError,
    reload: () => void periods.refetch(),
  };
}

/**
 * The semester in the address, or the next one. Once it starts, it is still the one shown.
 * `recordId` is the room or the proposal on screen: opened without a semester, it tells its own.
 */
export function useCentral(recordId?: string): Central {
  const { semester, filter, view } = useLocation();
  const { semesterId, without, failed, reload } = useSemester(recordId ?? "");
  const query = trpc.semesterOrganization.central.board.useQuery(
    { semesterId },
    { enabled: semesterId !== "" },
  );
  return {
    semesterId,
    // The way to any other page keeps the semester, whoever opened this one without it.
    place: { semester: semesterId || semester, filter, view },
    board: query.data,
    query,
    without,
    failed: failed || (query.isError && !query.data),
    retry: () => (failed ? reload() : void query.refetch()),
  };
}
