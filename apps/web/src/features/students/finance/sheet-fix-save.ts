import { priceAfterDiscountCents } from "@lazuli/domain";
import type { ContractTermsPatch } from "@lazuli/validators";
import copyPt from "../../../i18n/pt";
import {
  isDateOnly,
  scheduleInput,
  type RestructureInput,
  type ScheduleLine,
} from "../profile/contract-schedule-model";
import { isKept, isLocked, wholeOf, type ContractOnRecord } from "./sheet-fix";
import { WHOLE, enrollmentFrom, isFree, tuitionIn, type SheetState } from "./sheet-state";

const PRECISION = 10_000;
/** What a term is over: the tuition less the fixed discount, unless that takes all of it. */
function baseOf(monthly: number, discount: number): number {
  return monthly - discount > 0 ? monthly - discount : monthly;
}

/**
 * Reais as the percentage the contract keeps. The one it already has stays while it still gives
 * the same reais, so what nobody touched never becomes a change.
 */
export function pctOf(
  cents: number | null,
  { base, known, inMoney }: { base: number; known: number | null; inMoney: InMoney },
): number | null {
  if (cents === null) return null;
  if (known !== null && inMoney(base, known) === cents) return known;
  return base > 0 ? Math.round((cents / base) * WHOLE * PRECISION) / PRECISION : 0;
}
type InMoney = (base: number, pct: number) => number;
const interestOf: InMoney = (base, pct) => Math.round((base * pct) / WHOLE);
const discountOf: InMoney = (base, pct) => base - priceAfterDiscountCents(base, pct);

type Known = ContractOnRecord["terms"];
/** The server asks why there is a scholarship, and nobody is stopped for not writing it. */
function grantPatch({ scholarship, ...state }: SheetState, terms: Known): ContractTermsPatch {
  const whole = wholeOf({ ...state, scholarship });
  const why =
    scholarship?.agreement.trim() || terms.scholarshipAgreement || copyPt.contractSheetNoReason;
  return {
    ...(why !== terms.scholarshipAgreement && { scholarshipAgreement: why }),
    ...(whole && whole !== terms.baseMonthlyAmountCents && { baseMonthlyAmountCents: whole }),
  };
}
function monthlyPatch(
  { monthly }: SheetState,
  { terms, isOther }: { terms: Known; isOther: boolean },
): ContractTermsPatch {
  const changes = isOther || monthly !== terms.monthlyAmountCents;
  return monthly && changes ? { monthlyAmountCents: monthly } : {};
}
/** The scholarship, and the amount told the way the contract tells it with or without one. */
function pricePatch(state: SheetState, { terms }: ContractOnRecord): ContractTermsPatch {
  const pct = state.scholarship?.pct ?? 0;
  const isOther = pct !== terms.scholarshipPct;
  const price = pct > 0 ? grantPatch(state, terms) : monthlyPatch(state, { terms, isOther });
  const byTotal = !isFree(state) && state.byTotal !== terms.pricedByTotal;
  return {
    ...(isOther && { scholarshipPct: pct }),
    ...price,
    ...(byTotal && { pricedByTotal: state.byTotal }),
  };
}

/** Only the terms that changed; the ones this sheet does not show are never sent. */
export function fixedTerms(state: SheetState, contract: ContractOnRecord): ContractTermsPatch {
  const { terms: known } = contract;
  const patch = pricePatch(state, contract);
  // With all of it given, nothing is charged for these to be over.
  if (isFree(state)) return patch;
  const [discount, lateFee] = [state.terms.discount ?? 0, state.terms.lateFee ?? 0];
  if (discount !== (known.fixedDiscountCents ?? 0)) patch.fixedDiscountCents = discount;
  if (lateFee !== known.fixedLateFeeCents) patch.fixedLateFeeCents = lateFee;
  if (!state.monthly) return patch;
  return { ...patch, ...ratesPatch(state, { known, base: baseOf(state.monthly, discount) }) };
}

/** Interest and the discount for paying in time, which the contract keeps as percentages. */
function ratesPatch(
  state: SheetState,
  { known, base }: { known: Known; base: number },
): ContractTermsPatch {
  const { interest, punctuality } = state.terms;
  const patch: ContractTermsPatch = {};
  const rate = known.interestRatePctMonthly;
  const interestPct = pctOf(interest, { base, known: rate, inMoney: interestOf });
  if (interestPct !== rate) patch.interestRatePctMonthly = interestPct;
  if (state.scholarship) return patch;
  const onTime = known.punctualityDiscountPct;
  const onTimePct = pctOf(punctuality, { base, known: onTime, inMoney: discountOf });
  // Without its own word, the end of a scholarship would bring back the usual discount.
  if (onTimePct !== onTime || known.scholarshipPct > 0) patch.punctualityDiscountPct = onTimePct;
  return patch;
}

type Before = { state: SheetState; initial: SheetState; contract: ContractOnRecord };
/** Each installment as the server reads it: by what it asks for, without the fixed discount. */
function linesOf({ state, initial, contract }: Before): ScheduleLine[] {
  const known = new Map(contract.source.rows.map((row) => [row.installmentId, row]));
  const was = new Map(initial.rows.map((row) => [row.id, row]));
  const [before, discount] = [initial.terms.discount ?? 0, state.terms.discount ?? 0];
  const rows = tuitionIn(state.rows).flatMap((row): ScheduleLine[] => {
    const recorded = known.get(row.id);
    if (!recorded)
      return was.has(row.id)
        ? []
        : [{ key: row.id, before: null, dueDate: row.due, cents: row.cents - discount }];
    const line = { key: row.id, before: recorded };
    if (isLocked(state, row) || isDateOnly(recorded))
      return [{ ...line, dueDate: recorded.dueDate, cents: recorded.openPrincipalCents }];
    const change = row.cents - (was.get(row.id)?.cents ?? row.cents);
    // One that follows the contract is worth less by itself when the discount grows.
    const less =
      change !== 0 && row.own.discount === undefined && !isKept(state, row) ? discount - before : 0;
    return [{ ...line, dueDate: row.due, cents: recorded.openPrincipalCents + change - less }];
  });
  // Waived ones, and any this sheet has not read, are never taken out for not being here.
  const unseen = contract.source.rows
    .filter((row) => row.waived || !was.has(row.installmentId))
    .map((row) => ({
      key: row.installmentId,
      before: row,
      dueDate: row.dueDate,
      cents: row.waived ? row.nominalCents : row.openPrincipalCents,
    }));
  const listed = new Set(rows.map(({ key }) => key));
  return [...rows, ...unseen.filter(({ key }) => !listed.has(key))];
}

function endOf({ state, initial, contract }: Before): string | null {
  const { end } = enrollmentFrom(state);
  return end === enrollmentFrom(initial).end ? contract.source.endsOn : end;
}

/** What changed in the sheet, as one command of the contract: previewed, and undone as a whole. */
export function fixInput(before: Before): RestructureInput {
  const { state, contract } = before;
  const lines = linesOf(before);
  const input = scheduleInput(lines, { ...contract.source, newEnd: endOf(before) });
  const { discount } = state.terms;
  const terms = fixedTerms(state, contract);
  return {
    ...input,
    operations: [
      ...input.operations.map((row) =>
        row.type === "ADD" && discount ? { ...row, fixedDiscountCents: discount } : row,
      ),
      ...(Object.keys(terms).length > 0
        ? [
            {
              type: "SET_TERMS" as const,
              terms,
              scope: "UPCOMING" as const,
              keepOwn: true as const,
            },
          ]
        : []),
    ],
  };
}

const SHORTEST = 5;
const LONGEST = 2000;
/** The history always says something: what was typed, or what changed when that says too little. */
export function reasonFor(typed: string, summary: string): string {
  const [said, does] = [typed.trim(), summary || copyPt.editContractTerms];
  if (said.length >= SHORTEST) return said.slice(0, LONGEST);
  return (said ? `${said}. ${does}` : does).slice(0, LONGEST);
}
