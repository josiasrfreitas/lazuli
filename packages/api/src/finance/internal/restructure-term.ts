import { badRequest } from "../../trpc/errors.js";
import type { Term, TuitionChange } from "./restructure-schedule.js";
import type { SettlementItem } from "./settlement-data.js";
import { dateBR, toDateOnlyString } from "./shared.js";

export type ContractPeriod = {
  startsOn: Date | null;
  endsOn: Date | null;
  terminatedAt: Date | null;
  renewals: { startsOn: Date | null }[];
};
/** What a new last day does, said before confirmation; staff may still go ahead. */
export type TermWarning =
  | {
      code: "TERM_SHORTENED";
      endsOn: string;
      resultingEndsOn: string;
      /** Tuition still charged after the new last day; the new date alone cancels nothing. */
      laterInstallments: number;
    }
  | { code: "RENEWAL_OVERLAP"; renewalStartsOn: string; resultingEndsOn: string };

const dateOnly = (date: Date | null): string | null => date && toDateOnlyString(date);

export function contractTerm(contract: ContractPeriod, wanted: string | undefined): Term {
  const startsOn = dateOnly(contract.startsOn);
  const endsOn = dateOnly(contract.endsOn);
  if (wanted) {
    if (contract.terminatedAt)
      throw badRequest("O contrato já foi rescindido. A data de término não muda mais.");
    if (startsOn && wanted <= startsOn)
      throw badRequest(`O término precisa ser depois do início do contrato, ${dateBR(startsOn)}.`);
  }
  return { startsOn, endsOn, resultingEndsOn: wanted ?? endsOn };
}

/** The earliest renewal that would already be running on the given last day. */
export function renewalWithin(
  { renewals }: Pick<ContractPeriod, "renewals">,
  endsOn: string,
): string | null {
  const starts = renewals.flatMap((row) => dateOnly(row.startsOn) ?? []).toSorted();
  return starts.find((date) => date <= endsOn) ?? null;
}

/** Due dates of the whole tuition once the requested changes are saved. */
function resultingDueDates(items: SettlementItem[], tuition: TuitionChange[]): string[] {
  const removed = new Set(tuition.flatMap((plan) => plan.removed.map((row) => row.installmentId)));
  const moved = new Map(
    tuition.flatMap((plan) =>
      plan.moved.map((row) => [row.installmentId, row.resultingDueDate] as const),
    ),
  );
  return [
    ...items
      .filter((item) => item.order.kind === "TUITION" && !item.waivedAt && !removed.has(item.id))
      .map((item) => moved.get(item.id) ?? toDateOnlyString(item.dueDate)),
    ...tuition.flatMap((plan) => plan.added.map((line) => line.dueDate)),
  ];
}

export function termWarnings(
  { endsOn, resultingEndsOn }: Term,
  context: { contract: ContractPeriod; items: SettlementItem[]; tuition: TuitionChange[] },
): TermWarning[] {
  if (!resultingEndsOn || resultingEndsOn === endsOn) return [];
  if (endsOn && resultingEndsOn < endsOn) {
    const dates = resultingDueDates(context.items, context.tuition);
    const laterInstallments = dates.filter((date) => date > resultingEndsOn).length;
    return [{ code: "TERM_SHORTENED", endsOn, resultingEndsOn, laterInstallments }];
  }
  const renewalStartsOn = renewalWithin(context.contract, resultingEndsOn);
  return renewalStartsOn ? [{ code: "RENEWAL_OVERLAP", renewalStartsOn, resultingEndsOn }] : [];
}
