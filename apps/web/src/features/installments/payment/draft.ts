import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { CardFeeBearer } from "@lazuli/domain";
import type { RouterOutputs } from "@lazuli/api";
import {
  MAX_INTEREST_PCT,
  type FinanceInstallmentRow,
  type ManualCharges,
  type PaymentOperationInput,
} from "@lazuli/validators";
import { formatDateOnlyBR } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import { receiptFee } from "./card-fee";

const MAX_DATABASE_INSTALLMENTS = 2_147_483_647;

export type PreviewRow = RouterOutputs["finance"]["previewPayments"][number];
/**
 * Fine and interest typed for one charge; interest comes either in reais or as a percentage. A
 * typed zero charges none on this payment; an empty field leaves the contract's rule.
 */
export type DraftCharges = {
  lateFeeCents?: number | null;
  interestCents?: number | null;
  interestPct?: string;
  /** Opt-in: the punctuality discount whatever the date. */
  grantPunctualityDiscount?: boolean;
  /** Forgives every fine and interest, with or without the discount. */
  forgiveCharges?: boolean;
};
export type DraftItem = {
  row: FinanceInstallmentRow;
  receiptId: string;
  amount: number | null | undefined;
  charges?: DraftCharges;
};
export type PaymentDraft = {
  date: string;
  dateEdited?: boolean;
  method: PaymentOperationInput["method"];
  /** Set once someone picks a method; a planned method is only a suggestion before that. */
  methodEdited?: boolean;
  items: DraftItem[];
  totals: Record<string, number | null>;
  thirdPartyNames: Record<string, string>;
  externalFinancing: boolean;
  externalInstallments: Record<string, string>;
  /** Only what was changed by hand, per receipt; the rest follows the suggestion. */
  cardFees: Record<string, { pct?: string; bearer?: CardFeeBearer }>;
  /** Totals read from card slips, for the receipts whose amount came from one. */
  slipCents?: Record<string, number>;
};
type ChargesAction = { type: "charges"; id: string; value: DraftCharges };
type FeeAction =
  | { type: "cardFee"; id: string; pct: string | null }
  | { type: "feeBearer"; id: string; value: CardFeeBearer };
type DueDateAction = { type: "dueDate"; id: string; value: string };
export type DraftAction =
  | { type: "add"; row: FinanceInstallmentRow; receiptId: string }
  | { type: "remove"; id: string }
  | { type: "amount"; id: string; value: number | null }
  | { type: "split"; id: string; receiptId: string }
  | { type: "total"; id: string; value: number | null }
  | { type: "thirdPartyName"; id: string; value: string }
  | { type: "externalInstallments"; id: string; value: string }
  | FeeAction
  | ChargesAction
  | { type: "date"; value: string }
  /** The due date valid again after a negotiation was undone. */
  | DueDateAction
  | { type: "method"; value: PaymentDraft["method"]; externalFinancing?: boolean };

export function paymentDraftReducer(state: PaymentDraft, action: DraftAction): PaymentDraft {
  if (action.type === "add") return addDraftItem(state, action);
  if (action.type === "dueDate") return changeDueDate(state, action);
  if (action.type === "charges")
    return updateDraftItem(state, { id: action.id, changes: { charges: action.value } });
  if (action.type === "cardFee" || action.type === "feeBearer")
    return { ...state, cardFees: changeFee(state.cardFees, action) };
  return updateDraft(state, action);
}

function changeDueDate(state: PaymentDraft, action: DueDateAction): PaymentDraft {
  const item = state.items.find((entry) => entry.row.installmentId === action.id);
  if (!item) return state;
  const row = { ...item.row, dueDate: action.value };
  return updateDraftItem(state, { id: action.id, changes: { row } });
}

function updateDraft(
  state: PaymentDraft,
  action: Exclude<DraftAction, FeeAction | ChargesAction | DueDateAction | { type: "add" }>,
): PaymentDraft {
  switch (action.type) {
    case "date": {
      return { ...state, date: action.value, dateEdited: true };
    }
    case "method": {
      return {
        ...state,
        method: action.value,
        methodEdited: true,
        externalFinancing: action.externalFinancing ?? false,
      };
    }
    case "total": {
      return { ...state, totals: { ...state.totals, [action.id]: action.value } };
    }
    case "thirdPartyName": {
      return {
        ...state,
        thirdPartyNames: { ...state.thirdPartyNames, [action.id]: action.value },
      };
    }
    case "externalInstallments": {
      return {
        ...state,
        externalInstallments: { ...state.externalInstallments, [action.id]: action.value },
        // A rate typed for another number of installments no longer applies.
        cardFees: changeFee(state.cardFees, { type: "cardFee", id: action.id, pct: null }),
      };
    }
    case "remove": {
      return {
        ...state,
        items: state.items.filter((item) => item.row.installmentId !== action.id),
      };
    }
    case "amount": {
      return updateDraftItem(state, { id: action.id, changes: { amount: action.value } });
    }
    case "split": {
      return updateDraftItem(state, { id: action.id, changes: { receiptId: action.receiptId } });
    }
  }
}
function changeFee(fees: PaymentDraft["cardFees"], action: FeeAction): PaymentDraft["cardFees"] {
  const { [action.id]: current, ...others } = fees;
  if (action.type === "feeBearer")
    return { ...others, [action.id]: { ...current, bearer: action.value } };
  const bearer = current?.bearer;
  return {
    ...others,
    [action.id]: {
      ...(bearer ? { bearer } : {}),
      ...(action.pct === null ? {} : { pct: action.pct }),
    },
  };
}
function updateDraftItem(
  state: PaymentDraft,
  input: {
    id: string;
    changes: Partial<Pick<DraftItem, "amount" | "receiptId" | "charges" | "row">>;
  },
): PaymentDraft {
  return {
    ...state,
    items: state.items.map((item) =>
      item.row.installmentId === input.id ? { ...item, ...input.changes } : item,
    ),
  };
}
function addDraftItem(
  state: PaymentDraft,
  action: Extract<DraftAction, { type: "add" }>,
): PaymentDraft {
  if (state.items.some((item) => item.row.installmentId === action.row.installmentId)) return state;
  const existing = state.items.find((item) => item.row.payer.id === action.row.payer.id);
  return {
    ...state,
    items: [
      ...state.items,
      { row: action.row, receiptId: existing?.receiptId ?? action.receiptId, amount: undefined },
    ],
  };
}
export function initialPaymentDraft(rows: FinanceInstallmentRow[], date: string): PaymentDraft {
  let state: PaymentDraft = {
    date,
    method: "PIX",
    items: [],
    totals: {},
    thirdPartyNames: {},
    externalFinancing: false,
    externalInstallments: {},
    cardFees: {},
  };
  for (const row of rows)
    state = paymentDraftReducer(state, { type: "add", row, receiptId: crypto.randomUUID() });
  return state;
}
export function draftReceipts(
  draft: PaymentDraft,
  preview: PreviewRow[],
): PaymentOperationInput["receipts"] {
  const receipts = new Map<string, PaymentOperationInput["receipts"][number]>();
  for (const item of draft.items) {
    const line = preview.find((row) => row.installmentId === item.row.installmentId)?.line;
    const receipt = receipts.get(item.receiptId) ?? {
      commandId: item.receiptId,
      payerId: item.row.payer.id,
      amountCents: 0,
      allocations: [],
    };
    const allocation = draftAllocation(item, line);
    receipt.allocations.push(allocation);
    receipt.amountCents += allocation.amountCents;
    receipts.set(item.receiptId, receipt);
  }
  return [...receipts.values()].map((receipt) => {
    const thirdPartyName = draft.thirdPartyNames[receipt.commandId]?.trim();
    const times = Number(receiptInstallmentCount(draft, receipt.commandId));
    const cardFee = receiptFee(receipt, { draft, preview, times })?.command;
    return {
      ...receipt,
      ...(draft.externalFinancing
        ? { externalInstallments: times, ...(cardFee ? { cardFee } : {}) }
        : {}),
      ...(draft.method === "PIX" && thirdPartyName ? { thirdPartyName } : {}),
      amountCents:
        draft.totals[receipt.commandId] === undefined
          ? receipt.amountCents
          : (draft.totals[receipt.commandId] ?? 0),
    };
  });
}
type DraftAllocation = PaymentOperationInput["receipts"][number]["allocations"][number];
function draftAllocation(item: DraftItem, line: PreviewRow["line"] | undefined): DraftAllocation {
  const amountCents =
    item.amount === undefined ? (line?.quote.receivedCents ?? 0) : (item.amount ?? 0);
  const charges = withQuotedInterest(itemCharges(item), line?.manualCharges?.interestCents);
  return {
    installmentId: item.row.installmentId,
    amountCents,
    version: line?.version ?? "",
    ...(charges ? { charges } : {}),
  };
}

const PCT_DECIMALS = 10_000;
/** A percentage typed with a comma or a dot; null when it is not a usable number. */
export function parsePct(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const pct = Number(value.replace(",", "."));
  if (!(pct >= 0 && pct <= MAX_INTEREST_PCT)) return null;
  return Math.round(pct * PCT_DECIMALS) / PCT_DECIMALS;
}

/** Something typed as a percentage that is not one: it can be neither charged nor ignored. */
export function hasUnreadableInterest({ charges }: DraftItem): boolean {
  if (typeof charges?.interestCents === "number" || !charges?.interestPct?.trim()) return false;
  return parsePct(charges.interestPct) === null;
}

/** What goes to the server: only what was typed, zero included, interest in the unit it came in. */
export function itemCharges(item: DraftItem): ManualCharges | undefined {
  const lateFeeCents = item.charges?.lateFeeCents ?? null;
  const charges: ManualCharges = {
    ...(lateFeeCents === null ? {} : { lateFeeCents }),
    ...typedInterest(item.charges),
    ...(item.charges?.grantPunctualityDiscount ? { grantPunctualityDiscount: true } : {}),
    ...(item.charges?.forgiveCharges ? { forgiveCharges: true } : {}),
  };
  return Object.keys(charges).length > 0 ? charges : undefined;
}

function typedInterest(charges: DraftCharges | undefined): ManualCharges {
  const interestCents = charges?.interestCents ?? null;
  if (interestCents !== null) return { interestCents };
  const interestPct = parsePct(charges?.interestPct);
  return interestPct === null ? {} : { interestPct };
}

/** A typed percentage goes with the amount the preview worked out for it, so both are recorded. */
function withQuotedInterest(
  charges: ManualCharges | undefined,
  quotedCents: number | undefined,
): ManualCharges | undefined {
  if (!charges?.interestPct || charges.interestCents !== undefined || !quotedCents) return charges;
  return { ...charges, interestCents: quotedCents };
}

export function paymentDraftError(draft: PaymentDraft, preview: PreviewRow[]): string | null {
  if (!parseDateBR(draft.date)) return copyPt.enterAValidDate;
  if (draft.items.length === 0) return copyPt.addAtLeastOneReceiver;
  for (const item of draft.items) {
    const error = itemError(item, preview);
    if (error) return error;
  }
  for (const receipt of draftReceipts(draft, preview)) {
    const error = receiptError(receipt) ?? feeError(receipt, { draft, preview });
    if (error) return error;
  }
  return null;
}

function receiptError(receipt: PaymentOperationInput["receipts"][number]): string | null {
  if (
    receipt.externalInstallments !== undefined &&
    (!Number.isInteger(receipt.externalInstallments) ||
      receipt.externalInstallments < 1 ||
      receipt.externalInstallments > MAX_DATABASE_INSTALLMENTS)
  )
    return copyPt.pleaseInformValidAmountInstallmentsBank;
  if (receipt.amountCents !== receipt.allocations.reduce((sum, row) => sum + row.amountCents, 0))
    return copyPt.checkTotalReceivedMustMatchSumInstallments;
  return null;
}

function feeError(
  receipt: PaymentOperationInput["receipts"][number],
  { draft, preview }: { draft: PaymentDraft; preview: PreviewRow[] },
): string | null {
  const times = receipt.externalInstallments ?? 1;
  const fee = receiptFee(receipt, { draft, preview, times });
  return fee && !fee.command ? copyPt.payFeeMissing : null;
}

export function receiptInstallmentCount(draft: PaymentDraft, receiptId: string): string {
  const edited = draft.externalInstallments[receiptId];
  if (edited !== undefined) return edited;
  const items = draft.items.filter((item) => item.receiptId === receiptId);
  const material = items.length === 1 ? items[0]?.row.material : undefined;
  return String(material?.payment === "INSTALLMENTS" ? material.installmentCount : 1);
}

function itemError(item: DraftItem, preview: PreviewRow[]): string | null {
  const position = `${item.row.sequenceNumber}/${item.row.scheduleTotal}`;
  if (hasUnreadableInterest(item)) return formatMessage(copyPt.formatPayFixInterest, position);
  const row = preview.find((entry) => entry.installmentId === item.row.installmentId);
  if (!row?.line) return row?.error ?? copyPt.pleaseWaitForThePriorOfAllInstallments;
  const amount = item.amount === undefined ? row.line.quote.receivedCents : (item.amount ?? 0);
  if (amount <= 0 || amount > row.line.quote.settlementCents)
    return formatMessage(copyPt.formatInstallmentEnterAPositiveAmountUpToTheOutstanding, position);
  return null;
}
export function paymentDateLabel(date: string): string {
  return formatDateOnlyBR(date);
}

/**
 * Suggests the method planned for the selected receivables, when they all agree on one. The
 * cashier can still choose another: the plan is an intention, the receipt records what happened.
 */
export function withPlannedMethod(
  draft: PaymentDraft,
  {
    preview,
    methods,
  }: {
    preview: PreviewRow[];
    methods: readonly { code: string; allowsExternalInstallments: boolean }[];
  },
): PaymentDraft {
  if (draft.methodEdited || draft.items.length === 0) return draft;
  const planned = draft.items.map((item) => ({
    item,
    plan: preview.find((row) => row.installmentId === item.row.installmentId)?.line
      ?.materialReceipt,
  }));
  if (planned.some(({ plan }) => !plan?.plannedMethod)) return draft;
  const codes = new Set(planned.map(({ plan }) => plan?.plannedMethod));
  const method = methods.find((entry) => codes.size === 1 && codes.has(entry.code));
  if (!method) return draft;
  const installments: Record<string, string> = {};
  if (method.allowsExternalInstallments)
    for (const { item, plan } of planned)
      installments[item.receiptId] = String(plan?.plannedExternalInstallments ?? 1);
  return {
    ...draft,
    method: method.code,
    externalFinancing: method.allowsExternalInstallments,
    externalInstallments: { ...installments, ...draft.externalInstallments },
  };
}
