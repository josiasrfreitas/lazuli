"use client";
import { keepPreviousData } from "@tanstack/react-query";
import { isSignedOut } from "~/features/shared/session-expired";
import { parseDateBR } from "~/lib/masks";
import { trpc, type QueryResult } from "~/lib/trpc";
import { hasUnreadableInterest, itemCharges, type PaymentDraft, type PreviewRow } from "./draft";
import type { PaymentFormState } from "./logic";
import type { PaymentProofDrafts } from "./payment-proof";
import { suggestedDraft } from "./with-receipt-fields";

export function useSuggestedDraft(
  manualDraft: PaymentDraft,
  {
    methods = [],
    proofs,
  }: { methods: PaymentFormState["methods"] | undefined; proofs: PaymentProofDrafts },
): {
  draft: PaymentDraft;
  preview: PreviewRow[];
  loading: boolean;
  failed: boolean;
  signedOut: boolean;
  /** What is on screen is what the server answered for it. */
  ready: boolean;
  retry: () => void;
} {
  // The plan and the card fees, before any proof changes an amount; without proofs it is the same
  // request as the one below.
  const terms = usePaymentPreview(manualDraft);
  const draft = suggestedDraft(manualDraft, { preview: terms.data ?? [], methods, proofs });
  const query = usePaymentPreview(draft);
  const requests = [terms, query];
  const loading = requests.some((request) => request.isFetching);
  const failed = requests.some((request) => request.isError);
  return {
    draft,
    preview: withoutUnreadable(draft, onTheSameTerms(query.data ?? [], terms.data ?? [])),
    loading,
    failed,
    signedOut: requests.some((request) => isSignedOut(request.error)),
    ready: !(loading || failed || requests.some((request) => request.isPlaceholderData)),
    retry: () => {
      for (const request of requests) void request.refetch();
    },
  };
}

/**
 * The amounts come from the last answer, and the fee from the one that decided the method and took
 * the fee out of the slip. A charge the first could not quote stays unquoted.
 */
function onTheSameTerms(rows: PreviewRow[], terms: PreviewRow[]): PreviewRow[] {
  return rows.map((row) => {
    const first = terms.find((entry) => entry.installmentId === row.installmentId);
    if (!first?.line) return { ...row, line: null, error: first?.error ?? row.error };
    const { cardFee: _later, ...quoted } = row;
    return first.cardFee ? { ...quoted, cardFee: first.cardFee } : quoted;
  });
}

/** The request leaves unreadable interest out, so its answer is the contract's: not to be shown. */
function withoutUnreadable(draft: PaymentDraft, rows: PreviewRow[]): PreviewRow[] {
  const unreadable = new Set(
    draft.items.filter(hasUnreadableInterest).map((item) => item.row.installmentId),
  );
  return rows.map((row) => (unreadable.has(row.installmentId) ? { ...row, line: null } : row));
}

function usePaymentPreview(draft: PaymentDraft): QueryResult<PreviewRow[]> {
  const date = parseDateBR(draft.date);
  return trpc.finance.previewPayments.useQuery(
    {
      date: date ?? "",
      items: draft.items.map((item) => {
        const charges = itemCharges(item);
        return {
          installmentId: item.row.installmentId,
          ...(item.amount && item.amount > 0 ? { amountCents: item.amount } : {}),
          ...(charges ? { charges } : {}),
        };
      }),
    },
    {
      enabled: date !== null && draft.items.length > 0,
      retry: false,
      refetchOnWindowFocus: false,
      // The last numbers stay on screen, dimmed, while the new ones arrive; they cannot be sent.
      placeholderData: keepPreviousData,
    },
  );
}
