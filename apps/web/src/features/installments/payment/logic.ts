"use client";
import copyPt from "../../../i18n/pt";
import { useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { FinanceInstallmentRow, PaymentOperationInput } from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
import { keepPreviousData } from "@tanstack/react-query";
import { trpc, type QueryResult } from "~/lib/trpc";
import { parseDateBR } from "~/lib/masks";
import { businessDate } from "../view-model";
import { usePaymentConfirmation } from "./use-payment-confirmation";
import { suggestedDraft } from "./with-receipt-fields";
import type { PaymentProofDrafts } from "./payment-proof";
import {
  paymentDateLabel,
  draftReceipts,
  initialPaymentDraft,
  paymentDraftError,
  paymentDraftReducer,
  type DraftAction,
  type PaymentDraft,
  type PreviewRow,
} from "./draft";

const RECEIPT_READ_TIMEOUT_MS = 45_000;
export type PaymentFormState = {
  methods: RouterOutputs["finance"]["paymentMethods"];
  methodsLoading: boolean;
  methodsError: boolean;
  draft: PaymentDraft;
  dispatch: Dispatch<DraftAction>;
  preview: PreviewRow[];
  loading: boolean;
  error: string | null;
  submitting: boolean;
  uncertain: boolean;
  registered: boolean;
  uploading: boolean;
  proofs: PaymentProofDrafts;
  setProof: (receiptId: string, file: File | undefined) => void;
  setProofError: (receiptId: string, message: string) => void;
  attachItemProof: (item: PaymentDraft["items"][number], file: File) => void;
  finish: () => void;
  revision: number;
  submit: () => void;
  refresh: () => void;
  isSubmitting: () => boolean;
};
type PaymentFormInput = {
  rows: FinanceInstallmentRow[];
  onRegistered: () => void;
};
export function usePaymentForm(input: PaymentFormInput): PaymentFormState {
  const [manualDraft, dispatch] = useReducer(paymentDraftReducer, input.rows, seedDraft);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const methods = trpc.finance.paymentMethods.useQuery();
  const confirmation = usePaymentConfirmation(input.onRegistered);
  const proofEditor = usePaymentProofEditor(confirmation.locked, setError);
  const { draft, query, loading } = useSuggestedDraft(manualDraft, {
    methods: methods.data,
    proofs: proofEditor.proofs,
  });
  useIncomingRows({ rows: input.rows, dispatch, locked: confirmation.locked });
  const change = paymentDraftDispatch({ locked: confirmation.locked, setError, dispatch });
  const submit = createPaymentSubmit({
    draft,
    proofs: proofEditor.proofs,
    methods: methods.data ?? [],
    preview: query.data ?? [],
    previewPending: loading || query.isError || query.isPlaceholderData,
    confirmation,
    setError,
    setRevision,
  });
  return {
    methods: methods.data ?? [],
    methodsLoading: methods.isPending,
    methodsError: methods.isError,
    draft,
    dispatch: change,
    preview: query.data ?? [],
    loading,
    error: paymentFormError({
      error,
      confirmationError: confirmation.error,
      previewError: query.isError,
    }),
    submitting: confirmation.submitting,
    uncertain: confirmation.uncertain,
    registered: confirmation.registered,
    uploading: confirmation.uploading,
    proofs: proofEditor.proofs,
    setProof: proofEditor.setProof,
    setProofError: proofEditor.setProofError,
    attachItemProof: createAttachItemProof({ confirmation, proofEditor, change }),
    finish: confirmation.finish,
    revision,
    submit,
    isSubmitting: confirmation.isSubmitting,
    refresh: paymentRefresh({ setError, confirmation, query, methods }),
  };
}

function useSuggestedDraft(
  manualDraft: PaymentDraft,
  {
    methods = [],
    proofs,
  }: { methods: PaymentFormState["methods"] | undefined; proofs: PaymentProofDrafts },
): { draft: PaymentDraft; query: ReturnType<typeof usePaymentPreview>; loading: boolean } {
  // The plan and the card fees, before any proof changes an amount; without proofs it is the same
  // request as the one below.
  const terms = usePaymentPreview(manualDraft);
  const draft = suggestedDraft(manualDraft, { preview: terms.data ?? [], methods, proofs });
  const query = usePaymentPreview(draft);
  return { draft, query, loading: terms.isFetching || query.isFetching };
}

function createAttachItemProof({
  confirmation,
  proofEditor,
  change,
}: {
  confirmation: ReturnType<typeof usePaymentConfirmation>;
  proofEditor: ReturnType<typeof usePaymentProofEditor>;
  change: Dispatch<DraftAction>;
}): PaymentFormState["attachItemProof"] {
  return (item, file) => {
    if (confirmation.locked) return;
    const receiptId = crypto.randomUUID();
    proofEditor.setProofError(item.receiptId, "");
    change({ type: "split", id: item.row.installmentId, receiptId });
    proofEditor.setProof(receiptId, file);
  };
}

function paymentDraftDispatch({
  locked,
  setError,
  dispatch,
}: {
  locked: boolean;
  setError: (error: string | null) => void;
  dispatch: Dispatch<DraftAction>;
}): Dispatch<DraftAction> {
  return (action) => {
    if (locked) return;
    setError(null);
    dispatch(action);
  };
}

function paymentFormError({
  error,
  confirmationError,
  previewError,
}: {
  error: string | null;
  confirmationError: string | null;
  previewError: boolean;
}): string | null {
  return (
    error ?? confirmationError ?? (previewError ? copyPt.unableToCalculatePreviewTryAgain : null)
  );
}

function paymentRefresh({
  setError,
  confirmation,
  query,
  methods,
}: {
  setError: (error: string | null) => void;
  confirmation: ReturnType<typeof usePaymentConfirmation>;
  query: ReturnType<typeof usePaymentPreview>;
  methods: ReturnType<typeof trpc.finance.paymentMethods.useQuery>;
}): () => void {
  return () => {
    setError(null);
    confirmation.clearError();
    void query.refetch();
    void methods.refetch();
  };
}

function usePaymentProofEditor(
  locked: boolean,
  setError: (error: string | null) => void,
): Pick<PaymentFormState, "proofs" | "setProof" | "setProofError"> {
  const [proofs, setProofs] = useState<PaymentProofDrafts>({});
  const readers = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = readers.current;
    return () => {
      for (const reader of active.values()) reader.abort();
    };
  }, []);
  return {
    proofs,
    setProof: (receiptId, file) => {
      if (locked) return;
      setError(null);
      readers.current.get(receiptId)?.abort();
      const id = crypto.randomUUID();
      setProofs((current) => ({ ...current, [receiptId]: { id, file, error: "" } }));
      if (!file) return;
      const reader = new AbortController();
      readers.current.set(receiptId, reader);
      const finish = (fields: import("./receipt-fields").ReceiptFields): void => {
        setProofs((current) => {
          const proof = current[receiptId];
          return proof?.id === id ? { ...current, [receiptId]: { ...proof, fields } } : current;
        });
      };
      const timer = globalThis.setTimeout(() => {
        reader.abort();
        readers.current.delete(receiptId);
        finish({});
      }, RECEIPT_READ_TIMEOUT_MS);
      reader.signal.addEventListener("abort", () => globalThis.clearTimeout(timer), { once: true });
      void import("./read-receipt")
        .then((module) => module.readReceipt(file, reader.signal))
        .catch(() => ({}))
        .then((fields) => {
          if (reader.signal.aborted) return;
          readers.current.delete(receiptId);
          globalThis.clearTimeout(timer);
          finish(fields);
        });
    },
    setProofError: (receiptId, message) => {
      if (locked) return;
      setProofs((current) => ({
        ...current,
        [receiptId]: {
          ...current[receiptId],
          id: current[receiptId]?.id ?? crypto.randomUUID(),
          file: current[receiptId]?.file,
          error: message,
        },
      }));
    },
  };
}

type PaymentSubmitParams = {
  draft: PaymentDraft;
  proofs: PaymentProofDrafts;
  methods: RouterOutputs["finance"]["paymentMethods"];
  preview: PreviewRow[];
  previewPending: boolean;
  confirmation: ReturnType<typeof usePaymentConfirmation>;
  setError: (error: string | null) => void;
  setRevision: Dispatch<SetStateAction<number>>;
};

function createPaymentSubmit(params: PaymentSubmitParams): () => void {
  const { draft, proofs, preview, previewPending, confirmation, setError, setRevision } = params;
  return () => {
    if (confirmation.isSubmitting()) return;
    const problem = paymentSubmitProblem(params);
    if (problem || (!confirmation.uncertain && !confirmation.registered && previewPending)) {
      setError(problem ?? copyPt.waitForThePrelim);
      setRevision((value) => value + 1);
      return;
    }
    confirmation.send(buildCommand(draft, preview), proofs);
  };
}

function paymentSubmitProblem({
  draft,
  proofs,
  methods,
  preview,
  confirmation,
}: PaymentSubmitParams): string | null {
  if (confirmation.uncertain || confirmation.registered) return null;
  if (draft.items.some((item) => proofs[item.receiptId]?.file && !proofs[item.receiptId]?.fields))
    return copyPt.waitForTheReceiptToRead;
  const methodError = methods.some((method) => method.code === draft.method)
    ? null
    : copyPt.selectAFormOfPaymentAvailable;
  const proofError = draft.items.map((item) => proofs[item.receiptId]?.error).find(Boolean);
  return proofError || methodError || paymentDraftError(draft, preview);
}

function usePaymentPreview(draft: PaymentDraft): QueryResult<PreviewRow[]> {
  const date = parseDateBR(draft.date);
  return trpc.finance.previewPayments.useQuery(
    {
      date: date ?? "",
      items: draft.items.map((item) => ({
        installmentId: item.row.installmentId,
        ...(item.amount && item.amount > 0 ? { amountCents: item.amount } : {}),
      })),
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
export function usePaymentSearch(input: {
  search: string;
  page: number;
  enabled: boolean;
}): QueryResult<import("@lazuli/validators").FinanceInstallmentsOutput> {
  return trpc.finance.installments.useQuery(
    { view: "all", page: input.page, pageSize: 25, search: input.search },
    { enabled: input.enabled, placeholderData: keepPreviousData },
  );
}

function seedDraft(rows: FinanceInstallmentRow[]): PaymentDraft {
  return initialPaymentDraft(rows, paymentDateLabel(businessDate(new Date())));
}

function buildCommand(draft: PaymentDraft, preview: PreviewRow[]): PaymentOperationInput {
  return {
    operationId: crypto.randomUUID(),
    date: parseDateBR(draft.date) ?? "",
    method: draft.method,
    receipts: draftReceipts(draft, preview),
  };
}

function useIncomingRows({
  rows,
  dispatch,
  locked,
}: {
  rows: FinanceInstallmentRow[];
  dispatch: Dispatch<DraftAction>;
  locked: boolean;
}): void {
  const imported = useRef(new Set(rows.map((row) => row.installmentId)));
  useEffect(() => {
    if (locked) return;
    for (const row of rows) {
      if (imported.current.has(row.installmentId)) continue;
      imported.current.add(row.installmentId);
      dispatch({ type: "add", row, receiptId: crypto.randomUUID() });
    }
  }, [rows, dispatch, locked]);
}
