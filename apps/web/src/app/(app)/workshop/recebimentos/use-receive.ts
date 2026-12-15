"use client";
import { useState } from "react";
import type { CardFeeBearer } from "@lazuli/domain";
import { formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import {
  cardFee,
  configuredRate,
  openCharges,
  quoteLine,
  TODAY,
  type Charge,
  type Count,
  type Line,
  type Scenario,
} from "./model";

const PARTIAL_CENTS = 10_000;
const EXAMPLE_TIMES = 6;
const MAX_PCT = 100;
const LEAVE_MS = 180;

export type CardTermsDraft = { times: number; pct: string | null; bearer?: CardFeeBearer };
export type Receipt = {
  id: string;
  payer: string;
  lines: Line[];
  receivedCents: number;
  card: {
    times: number;
    pct: number;
    pctText: string;
    source: "agreed" | "configured" | "edited";
    bearer: CardFeeBearer;
  };
  feeBaseCents: number;
  feeCents: number;
  feeInvalid: boolean;
  /** What goes on the card, with the fee when the student bears it. */
  chargedCents: number;
  /** What is left for the school after the operator keeps its part. */
  schoolCents: number;
};
type Draft = {
  date: string;
  method: string;
  items: Charge[];
  leaving: string[];
  amounts: Record<string, number | null | undefined>;
  split: Record<string, string>;
  card: Record<string, CardTermsDraft>;
  thirdParty: Record<string, string>;
  proofs: Record<string, string>;
};

function initialDraft(scenario: Scenario, count: Count): Draft {
  const items = openCharges(scenario).slice(0, Number(count));
  const first = items[0];
  const card = ["cartao", "combinada", "mista"].includes(scenario);
  return {
    date: formatDateOnlyBR(TODAY),
    method: card ? "CREDIT" : "PIX",
    items,
    leaving: [],
    amounts: scenario === "parcial" && first ? { [first.id]: PARTIAL_CENTS } : {},
    split: {},
    card: {},
    thirdParty: scenario === "terceiro" && first ? { [first.payer]: "Marcos Vinícius Jesus" } : {},
    proofs: {},
  };
}

function pctLabel(value: number): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}

const typedPct = (text: string): number =>
  text.trim() === "" ? Number.NaN : Number(text.replace(",", "."));

function receiptCard(lines: Line[], draft: CardTermsDraft | undefined): Receipt["card"] {
  const books = lines.some((line) => line.charge.origin === "MATERIAL");
  const agreed = lines.find((line) => line.charge.agreedFee)?.charge.agreedFee;
  const {
    times,
    pct,
    bearer = "STUDENT",
  } = draft ?? { times: agreed?.times ?? (books ? EXAMPLE_TIMES : 1), pct: null };
  if (pct !== null) return { times, pct: typedPct(pct), pctText: pct, source: "edited", bearer };
  if (agreed?.times === times)
    return { times, pct: agreed.pct, pctText: pctLabel(agreed.pct), source: "agreed", bearer };
  const standard = configuredRate(times);
  return { times, pct: standard, pctText: pctLabel(standard), source: "configured", bearer };
}

function toReceipts(draft: Draft, lines: Line[]): Receipt[] {
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const id = draft.split[line.charge.id] || line.charge.payer;
    groups.set(id, [...(groups.get(id) ?? []), line]);
  }
  return [...groups].map(([id, unsorted]) => {
    const rows = unsorted.toSorted((left, right) =>
      left.charge.dueDate.localeCompare(right.charge.dueDate),
    );
    const card = receiptCard(rows, draft.card[id]);
    const feeInvalid = !Number.isFinite(card.pct) || card.pct < 0 || card.pct >= MAX_PCT;
    const applies = draft.method === "CREDIT" && !feeInvalid;
    const fee = cardFee(rows, { pct: applies ? card.pct : 0, bearer: card.bearer });
    const receivedCents = rows.reduce(
      (sum, row) => sum + (row.invalid ? 0 : row.quote.receivedCents),
      0,
    );
    const chargedCents = receivedCents + (card.bearer === "STUDENT" ? fee.feeCents : 0);
    return {
      id,
      payer: rows[0]?.charge.payer ?? "",
      lines: rows,
      receivedCents,
      chargedCents,
      schoolCents: chargedCents - fee.feeCents,
      card,
      feeBaseCents: fee.baseCents,
      feeCents: fee.feeCents,
      feeInvalid: draft.method === "CREDIT" && fee.baseCents > 0 && feeInvalid,
    };
  });
}

const sum = (lines: Line[], pick: (line: Line) => number): number =>
  lines.reduce((total, line) => total + pick(line), 0);

type Totals = Record<
  | "receivedCents"
  | "feeCents"
  | "chargedCents"
  | "schoolCents"
  | "balanceCents"
  | "interestCents"
  | "discountCents"
  | "remainingCents",
  number
>;
export type ReceiveState = {
  draft: Draft;
  lines: Line[];
  receipts: Receipt[];
  available: Charge[];
  totals: Totals;
  dateInvalid: boolean;
  blocked: boolean;
  patch: (change: Partial<Draft>) => void;
  add: (charge: Charge) => void;
  drop: (id: string) => void;
  removeNow: (id: string) => void;
  setAmount: (id: string, amount: number | null) => void;
  setCard: (id: string, card: CardTermsDraft) => void;
  setThirdParty: (id: string, name: string) => void;
  setProof: (id: string, name: string) => void;
  separate: (id: string) => void;
};

export function useReceive(scenario: Scenario, count: Count): ReceiveState {
  const [draft, setDraft] = useState(() => initialDraft(scenario, count));
  const patch = (change: Partial<Draft>): void => setDraft((now) => ({ ...now, ...change }));
  const date = parseDateBR(draft.date);
  const dateInvalid = date === null || date > TODAY;
  const lines = draft.items.map((charge) =>
    quoteLine(charge, { date: dateInvalid ? TODAY : date, amount: draft.amounts[charge.id] }),
  );
  const receipts = toReceipts(draft, lines);
  const receivedCents = receipts.reduce((total, receipt) => total + receipt.receivedCents, 0);
  const feeCents = receipts.reduce((total, receipt) => total + receipt.feeCents, 0);
  const chargedCents = receipts.reduce((total, receipt) => total + receipt.chargedCents, 0);
  const drop = (id: string): void => {
    patch({ leaving: [...draft.leaving, id] });
    globalThis.setTimeout(() => {
      setDraft((now) => ({
        ...now,
        items: now.items.filter((charge) => charge.id !== id),
        leaving: now.leaving.filter((entry) => entry !== id),
      }));
    }, LEAVE_MS);
  };
  return {
    draft,
    patch,
    lines,
    receipts,
    dateInvalid,
    available: openCharges(scenario).filter(
      (charge) => !draft.items.some((item) => item.id === charge.id),
    ),
    totals: {
      receivedCents,
      feeCents,
      chargedCents,
      schoolCents: chargedCents - feeCents,
      balanceCents: sum(lines, (line) => line.quote.balanceCents),
      interestCents: sum(lines, (line) => line.quote.newInterestCents),
      discountCents: sum(lines, (line) => line.quote.discountCents),
      remainingCents: sum(lines, (line) => line.quote.remainingCents),
    },
    blocked:
      draft.items.length === 0 ||
      dateInvalid ||
      lines.some((line) => line.invalid) ||
      receipts.some((receipt) => receipt.feeInvalid),
    add: (charge: Charge) => patch({ items: [...draft.items, charge] }),
    drop,
    removeNow: (id: string) => patch({ items: draft.items.filter((charge) => charge.id !== id) }),
    setAmount: (id: string, amount: number | null) =>
      patch({ amounts: { ...draft.amounts, [id]: amount } }),
    setCard: (id: string, card: CardTermsDraft) => patch({ card: { ...draft.card, [id]: card } }),
    setThirdParty: (id: string, name: string) =>
      patch({ thirdParty: { ...draft.thirdParty, [id]: name } }),
    setProof: (id: string, name: string) => patch({ proofs: { ...draft.proofs, [id]: name } }),
    separate: (id: string) =>
      patch({ split: { ...draft.split, [id]: draft.split[id] ? "" : `separado:${id}` } }),
  };
}
