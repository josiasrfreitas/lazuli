import { Prisma } from "@lazuli/db/prisma";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import {
  agreedTerms,
  installmentTerms,
  keptTerms,
  type InstallmentTerms,
} from "./installment-terms.js";
import {
  interestCorrection,
  saveInterest,
  withInterest,
  type InterestCorrection,
} from "./restructure-interest.js";
import type { previewTerms } from "./restructure-terms.js";
import type { SettlementItem } from "./settlement-data.js";
import { listedBalanceCents, settlementTerms } from "./settlement-history.js";
import { owedOn } from "./settlement-owed.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Operation = ContractRestructurePreview["operations"][number];
type Scope = Extract<Operation, { type: "SET_TERMS" }>["scope"];
type Clock = { today: string; now: Date };
/** What the new terms reach, for staff to see before confirming. */
export type TermsReach = {
  scope: Scope;
  /** Overdue installments still owed that keep the terms they had. */
  keepingOldTerms: number;
  /** Overdue installments that take the new terms, apart from those moved in the same change. */
  overdue: { count: number; beforeCents: number; afterCents: number };
};
type Revision = {
  installmentId: string;
  /** The column to write; undefined leaves it alone. */
  stored: InstallmentTerms | null | undefined;
  correction: InterestCorrection | null;
};
export type TermsPlan = {
  /** Every installment as it reads under the new terms. */
  items: Map<string, SettlementItem>;
  revisions: Revision[];
  reach: TermsReach | null;
};

const text = (terms: InstallmentTerms | null): string => JSON.stringify(terms);
export const isSettled = (item: SettlementItem): boolean =>
  item.waivedAt !== null || listedBalanceCents(item) <= 0;

/** Where each installment lands in this same change: a new date, or gone. */
function destinations(operations: Operation[]): Map<string, string | null> {
  const result = new Map<string, string | null>();
  for (const row of operations) {
    if (row.type === "MOVE" && row.dueDate) result.set(row.installmentId, row.dueDate);
    if (row.type === "REMOVE") result.set(row.installmentId, null);
    if (row.type === "REDISTRIBUTE") for (const id of row.installmentIds) result.set(id, null);
  }
  return result;
}

/** Due today is not overdue. A negotiated installment already owed charges from its first date. */
function isOverdue(
  item: SettlementItem,
  { moved, today }: { moved: string | undefined; today: string },
): boolean {
  if (moved) return moved < today;
  return toDateOnlyString(item.dueDate) < today || settlementTerms(item).dueDate < today;
}

type Terms = { before: InstallmentTerms; after: InstallmentTerms };
type Kept = { settled: boolean; overdue: boolean; keeps: boolean };

function whatKeeps(
  item: SettlementItem,
  input: { scope: Scope; moved: string | undefined; today: string },
): Kept {
  const { scope, moved, today } = input;
  const settled = isSettled(item);
  const overdue = isOverdue(item, { moved, today });
  return { settled, overdue, keeps: settled || (scope === "UPCOMING" && overdue) };
}

/** The column under the new terms, and the installment as it reads once they are saved. */
function revise(
  item: SettlementItem,
  { keeps, terms }: { keeps: boolean; terms: Terms },
): { revised: SettlementItem; stored: InstallmentTerms | null | undefined } {
  const own = agreedTerms(item);
  const old = text(terms.before) === text(terms.after) ? null : terms.before;
  const stored = keeps ? (own ?? old) : null;
  return {
    // Stated in memory even when it follows the contract, whose new terms are not saved yet.
    revised: { ...item, agreedTerms: stored ?? terms.after },
    stored: text(stored) === text(own) ? undefined : stored,
  };
}

const changed = (item: SettlementItem, revised: SettlementItem): boolean =>
  text(installmentTerms(item)) !== text(installmentTerms(revised));

type Reached = {
  item: SettlementItem;
  revised: SettlementItem;
  correction: InterestCorrection | null;
  clock: Clock;
};
function addOverdue({ overdue }: TermsReach, input: Reached): void {
  const { item, revised, correction, clock } = input;
  const corrected = withInterest(revised, { correction, now: clock.now });
  overdue.count += 1;
  overdue.beforeCents += owedOn(item, clock.today);
  overdue.afterCents += owedOn(corrected, clock.today);
}

/** Null when the installment is not affected or keeps the terms it already had. */
const correctionOf = (
  item: SettlementItem,
  { revised, affected }: { revised: SettlementItem; affected: boolean },
): InterestCorrection | null =>
  affected && changed(item, revised) ? interestCorrection(revised) : null;

/** An overdue installment either takes the new terms or, still owed, keeps the ones it had. */
function countOverdue(
  reach: TermsReach,
  { kept, affected, ...input }: Reached & { kept: Kept; affected: boolean },
): void {
  const { settled, overdue, keeps } = kept;
  if (affected && overdue) addOverdue(reach, input);
  if (overdue && !settled && keeps) reach.keepingOldTerms += 1;
}

/**
 * Settled installments never change terms, so a later refund still reads the old ones. From now
 * on, overdue ones keep theirs too. The rest follow the contract, with nothing stored.
 */
function planScope(
  items: SettlementItem[],
  input: { scope: Scope; operations: Operation[]; terms: Terms; clock: Clock },
): TermsPlan & { reach: TermsReach } {
  const { scope, operations, terms, clock } = input;
  const landing = destinations(operations);
  const plan: TermsPlan & { reach: TermsReach } = {
    items: new Map(items.map((item) => [item.id, item])),
    revisions: [],
    reach: { scope, keepingOldTerms: 0, overdue: { count: 0, beforeCents: 0, afterCents: 0 } },
  };
  // Without a change in what an installment keeps, "from now on" is what already happens.
  if (scope === "UPCOMING" && text(terms.before) === text(terms.after)) return plan;
  const moving = new Set(
    operations.flatMap((row) => (row.type === "MOVE" ? row.installmentId : [])),
  );
  for (const item of items) {
    const moved = landing.get(item.id);
    if (item.order.kind !== "TUITION" || moved === null) continue;
    const kept = whatKeeps(item, { scope, moved, today: clock.today });
    const { revised, stored } = revise(item, { keeps: kept.keeps, terms });
    plan.items.set(item.id, revised);
    // A moved installment is corrected with its new date and amount.
    const affected = !kept.keeps && !moving.has(item.id);
    const correction = correctionOf(item, { revised, affected });
    countOverdue(plan.reach, { kept, affected, item, revised, correction, clock });
    if (stored !== undefined || correction)
      plan.revisions.push({ installmentId: item.id, stored, correction });
  }
  return plan;
}

export function planTerms(
  items: SettlementItem[],
  change: { operations: Operation[]; terms: ReturnType<typeof previewTerms>; clock: Clock },
): TermsPlan {
  const { operations, terms, clock } = change;
  const scope = operations.find((row) => row.type === "SET_TERMS")?.scope;
  if (!scope)
    return { items: new Map(items.map((item) => [item.id, item])), revisions: [], reach: null };
  const kept = { before: keptTerms(terms.before), after: keptTerms(terms.after) };
  const plan = planScope(items, { scope, operations, terms: kept, clock });
  const same = JSON.stringify(terms.before) === JSON.stringify(terms.after);
  if (same && plan.revisions.length === 0)
    throw badRequest("Altere ao menos uma condição do contrato.");
  return plan;
}

export async function saveInstallmentTerms(
  database: FinanceDatabase,
  { installmentId, stored }: { installmentId: string; stored: InstallmentTerms | null },
): Promise<void> {
  await database.installment.update({
    where: { id: installmentId },
    data: { agreedTerms: stored === null ? Prisma.DbNull : keptTerms(stored) },
  });
}

export async function saveTerms(
  database: FinanceDatabase,
  { revisions, staffUserId, now }: { revisions: Revision[]; staffUserId: string; now: Date },
): Promise<void> {
  for (const { installmentId, stored, correction } of revisions) {
    if (stored !== undefined) await saveInstallmentTerms(database, { installmentId, stored });
    if (correction) await saveInterest(database, { installmentId, correction, staffUserId, now });
  }
}
