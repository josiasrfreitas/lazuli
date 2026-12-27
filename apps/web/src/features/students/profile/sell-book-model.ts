import type { RouterOutputs } from "@lazuli/api";
import { addCalendarMonths } from "@lazuli/domain";
import { materialDueDatesInPeriod, type ContractMaterialInput } from "@lazuli/validators";
import { bookQuote } from "~/features/contracts/book-agreement";
import { initialBookTerms } from "~/features/contracts/book-receipt-terms";
import { plannedScheduleLine, scheduleAmounts } from "~/features/contracts/book-schedule-model";

type Summary = RouterOutputs["finance"]["studentSummary"];
type Stage = RouterOutputs["finance"]["contractMaterialOptions"][number];
type Prices = NonNullable<RouterOutputs["finance"]["readMaterialPrice"]>;
type Planned = RouterOutputs["finance"]["studentBooks"]["planned"][number];

export type SaleContract = {
  id: string;
  startsOn: string;
  endsOn: string;
  /** Anchor of the monthly due day, when there is tuition to follow. */
  firstDueDate: string | null;
  /** Discount on the tuition only; the book has its own price and scholarship. */
  scholarshipPct: number;
};

type ContractDates = Pick<
  Summary["contracts"][number],
  "id" | "startsOn" | "endsOn" | "schedules" | "scholarshipPct"
>;

function saleContract(contract: ContractDates): SaleContract[] {
  const { id, startsOn, endsOn, schedules, scholarshipPct } = contract;
  if (!startsOn || !endsOn) return [];
  const tuition = schedules.find((schedule) => schedule.kind === "TUITION");
  return [{ id, startsOn, endsOn, firstDueDate: tuition?.firstDueDate ?? null, scholarshipPct }];
}

/**
 * The contract a sale belongs to: in force today (the newest of several), else the next to start,
 * else the last that ended. Without any, the book is sold on its own.
 */
export function sellingContract(summary: {
  asOf: string;
  contracts: readonly ContractDates[];
}): SaleContract | null {
  const { asOf } = summary;
  const newestFirst = summary.contracts
    .flatMap((contract) => saleContract(contract))
    .toSorted((left, right) => right.startsOn.localeCompare(left.startsOn));
  return (
    newestFirst.find(({ startsOn, endsOn }) => startsOn <= asOf && endsOn >= asOf) ??
    newestFirst.findLast(({ startsOn }) => startsOn > asOf) ??
    newestFirst.toSorted((left, right) => right.endsOn.localeCompare(left.endsOn))[0] ??
    null
  );
}

export function contractById(summary: Summary, id: string): SaleContract | null {
  return (
    summary.contracts.flatMap((row) => saleContract(row)).find((contract) => contract.id === id) ??
    null
  );
}

/** The next monthly due date still inside the contract; today when there is none left. */
export function firstDueSuggestion(contract: SaleContract | null, today: string): string {
  if (!contract) return today;
  const { firstDueDate, startsOn, endsOn } = contract;
  const earliest = today > startsOn ? today : startsOn;
  if (firstDueDate)
    for (let month = 0; ; month += 1) {
      const due = addCalendarMonths(firstDueDate, month);
      if (due > endsOn) break;
      if (due >= earliest) return due;
    }
  return earliest;
}

/** The contract row this sale fills, as the server picks it: the same book, else an open one. */
export function plannedFor(
  planned: readonly Planned[],
  { contractId, stageId }: { contractId: string | undefined; stageId: string },
): Planned | undefined {
  const rows = planned.filter((book) => book.contractId === contractId);
  return (
    rows.find((book) => book.stageId === stageId) ?? rows.find((book) => book.stageId === null)
  );
}

export type SaleDraft = {
  cents: number | null;
  count: number;
  scholarshipPct: number | undefined;
  scholarshipAgreement: string | null | undefined;
};

/** A price agreed in the contract comes first, then the one typed, then the list. */
export function saleCents(
  typed: number | null,
  { agreed, stage, prices }: { agreed: number | null; stage: Stage | undefined; prices: Prices },
): number | null {
  if (agreed !== null) return agreed;
  if (typed !== null || !stage) return typed;
  return (stage.track.ageGroup === "CHILD" ? prices.child : prices.adult).cashCents;
}

/**
 * Selling only plans the charge: nominal value, no method and no card fee. An agreed price is
 * always sent, even when it equals the list, because the server checks it against the contract.
 */
export function saleTerms(
  draft: SaleDraft,
  { stage, prices, agreed = false }: { stage: Stage; prices: Prices; agreed?: boolean },
): ContractMaterialInput {
  const base = initialBookTerms(stage, prices);
  const custom = agreed || draft.cents !== base.expectedTotalCents;
  return {
    ...base,
    receivedMethod: undefined,
    schedule: Array.from({ length: draft.count }, () => plannedScheduleLine),
    ...(custom && draft.cents !== null && { priceOverrideCents: draft.cents }),
    ...(draft.scholarshipPct && {
      scholarshipPct: draft.scholarshipPct,
      scholarshipAgreement: draft.scholarshipAgreement,
    }),
  };
}

export type SaleLine = { number: number; dueDate: string; cents: number };

/** The charges the server will create; empty when the scholarship leaves nothing to collect. */
export function saleLines(
  terms: ContractMaterialInput,
  { prices, firstDueDate }: { prices: Prices; firstDueDate: string },
): SaleLine[] {
  const { net } = bookQuote(terms, prices);
  if (net <= 0) return [];
  return scheduleAmounts(terms.schedule ?? [plannedScheduleLine], net).map((cents, index) => ({
    number: index + 1,
    dueDate: addCalendarMonths(firstDueDate, index),
    cents,
  }));
}

/** Only a notice: the family may agree on a date after the contract. */
export function saleFitsContract(
  terms: ContractMaterialInput,
  { contract, firstDueDate }: { contract: SaleContract; firstDueDate: string },
): boolean {
  const { startsOn, endsOn } = contract;
  return materialDueDatesInPeriod(terms.schedule ?? [plannedScheduleLine], {
    startsOn,
    endsOn,
    firstDueDate,
  });
}
