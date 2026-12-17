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

/** The semester in the address, or the next one. Once it starts, it is still the one shown. */
export function useCentral(): Central {
  const { semester, filter } = useLocation();
  const periods = trpc.semesterOrganization.semesters.useQuery();
  const search = { periods: periods.data ?? [], today: toDateOnlySaoPaulo(new Date()) };
  const semesterId =
    resolveSemesterId({ ...search, selectedPeriod: semester ?? "proximo" }) ||
    resolveSemesterId({ ...search, selectedPeriod: "" });
  const query = trpc.semesterOrganization.central.board.useQuery(
    { semesterId },
    { enabled: semesterId !== "" },
  );
  return {
    semesterId,
    place: { semester, filter },
    board: query.data,
    query,
    without: periods.isSuccess && semesterId === "",
    failed: periods.isError || (query.isError && !query.data),
    retry: () => void (periods.isError ? periods.refetch() : query.refetch()),
  };
}
