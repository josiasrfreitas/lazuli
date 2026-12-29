import { normalizeSearch } from "@lazuli/domain";
import type { SearchSelectOption } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useLedger } from "./store";

const FRESH_MS = 300_000;

/** A book of the catalog, or only a name when `stageId` is null. */
export type BookChoice = { stageId: string | null; name: string };
export type Books = {
  loading: boolean;
  failed: boolean;
  retry: () => void;
  /** The ones the search finds; a book the student has comes last and says so. */
  find: (query: string) => SearchSelectOption[];
  nameOf: (stageId: string) => string | null;
  /** Agreed in this contract, or the school's price; null while there is none. */
  priceOf: (stageId: string, contractId: string | null) => number | null;
  /** The price is of this contract, and not the school's. */
  isAgreed: (stageId: string, contractId: string | null) => boolean;
  /** The book the student needs next, when the school can tell. */
  suggested: string | null;
  owns: (stageId: string) => boolean;
};

/** The catalog, its prices and what this student already has, asked only where a book is chosen. */
export function useBooks(enabled: boolean): Books {
  const { studentId } = useLedger();
  const options = { enabled, staleTime: FRESH_MS };
  const catalog = trpc.finance.contractMaterialOptions.useQuery(undefined, options);
  const prices = trpc.finance.readMaterialPrice.useQuery(undefined, options);
  const mine = trpc.finance.studentBooks.useQuery({ studentId }, { enabled });
  const stages = catalog.data ?? [];
  const owned = mine.data?.soldStageIds ?? [];
  const known = (stageId: string): (typeof stages)[number] | undefined =>
    stages.find(({ id }) => id === stageId);
  const agreedPrice = (stageId: string, contractId: string | null): number | null =>
    mine.data?.planned.find((book) => book.stageId === stageId && book.contractId === contractId)
      ?.agreedPriceCents || null;
  return {
    // Without the prices a book would come in as if it had none.
    loading: enabled && (catalog.isPending || prices.isPending),
    failed: catalog.isError,
    retry: () => void Promise.all([catalog.refetch(), prices.refetch(), mine.refetch()]),
    find: (query) => {
      const term = normalizeSearch(query);
      return stages
        .filter(({ name, internalCode, track }) =>
          normalizeSearch(`${name} ${internalCode} ${track.name}`).includes(term),
        )
        .toSorted(
          (left, right) => Number(owned.includes(left.id)) - Number(owned.includes(right.id)),
        )
        .map(({ id, name, internalCode, track }) => ({
          id,
          label: name,
          description: owned.includes(id)
            ? formatMessage(copyPt.ledgerBookOwned, track.name)
            : `${track.name} · ${internalCode}`,
        }));
    },
    nameOf: (stageId) => known(stageId)?.name ?? null,
    priceOf: (stageId, contractId) => {
      const agreed = agreedPrice(stageId, contractId);
      if (agreed) return agreed;
      const stage = known(stageId);
      if (!stage || !prices.data) return null;
      return prices.data[stage.track.ageGroup === "CHILD" ? "child" : "adult"].cashCents;
    },
    isAgreed: (stageId, contractId) => agreedPrice(stageId, contractId) !== null,
    suggested: mine.data?.suggestedStageId ?? null,
    owns: (stageId) => owned.includes(stageId),
  };
}
