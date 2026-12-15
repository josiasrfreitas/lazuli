import { settledBySlip } from "./card-fee";
import {
  receiptInstallmentCount,
  withPlannedMethod,
  type DraftItem,
  type PaymentDraft,
  type PreviewRow,
} from "./draft";
import type { PaymentProofDrafts } from "./payment-proof";

type Known = {
  preview: PreviewRow[];
  methods: Parameters<typeof withPlannedMethod>[1]["methods"];
  proofs: PaymentProofDrafts;
};

/**
 * What was typed, over what the plan and the proofs suggest. The method comes first: it says
 * whether the amount on a slip has the card fee inside.
 */
export function suggestedDraft(draft: PaymentDraft, { proofs, ...known }: Known): PaymentDraft {
  return withReceiptFields(withPlannedMethod(draft, known), { proofs, preview: known.preview });
}

export function withReceiptFields(
  draft: PaymentDraft,
  { proofs, preview }: Pick<Known, "proofs" | "preview">,
): PaymentDraft {
  const receiptIds = new Set(draft.items.map((item) => item.receiptId));
  const dates = new Set([...receiptIds].map((id) => proofs[id]?.fields?.date));
  const [date] = dates;
  const counts = new Map<string, number>();
  for (const item of draft.items) counts.set(item.receiptId, (counts.get(item.receiptId) ?? 0) + 1);
  const slipCents: Record<string, number> = {};
  const items = draft.items.map((item) => {
    const cents = proofs[item.receiptId]?.fields?.cents;
    if (item.amount !== undefined || !cents || counts.get(item.receiptId) !== 1) return item;
    const amount = slipAmount(item, { draft, preview, cents });
    if (amount === null) return item;
    slipCents[item.receiptId] = cents;
    return { ...item, amount };
  });
  return {
    ...draft,
    slipCents,
    date: !draft.dateEdited && dates.size === 1 && date ? date : draft.date,
    items,
  };
}

function slipAmount(
  item: DraftItem,
  { draft, preview, cents }: { draft: PaymentDraft; preview: PreviewRow[]; cents: number },
): number | null {
  const { installmentId } = item.row;
  // Until the charge is quoted nobody knows whether the slip has a fee inside.
  if (item.row.origin === "MATERIAL" && !preview.some((row) => row.installmentId === installmentId))
    return null;
  return settledBySlip(
    { commandId: item.receiptId, installmentId, cents },
    { draft, preview, times: Number(receiptInstallmentCount(draft, item.receiptId)) },
  );
}
