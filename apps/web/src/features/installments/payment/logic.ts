"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  MAX_PAYMENT_INSTALLMENTS,
  type FinanceInstallmentRow,
  type PaymentOperationInput,
} from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
import { keepPreviousData } from "@tanstack/react-query";
import { trpc, type QueryResult } from "~/lib/trpc";
import { parseDateBR } from "~/lib/masks";
import { isSignedOut } from "~/features/shared/session-expired";
import { businessDate, chargeLabel } from "../view-model";
import { usePaymentConfirmation } from "./use-payment-confirmation";
import { useSuggestedDraft } from "./suggested-draft";
import type { PaymentProofDrafts } from "./payment-proof";
import { studentNames } from "./payment-lines";
import { registeredPayment, type KeptTerms, type RegisteredPayment } from "./registered-payment";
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
  /** The session expired; the draft waits for the login. */
  signedOut: boolean;
  /** Something was typed, chosen or attached since it opened. */
  touched: boolean;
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
  kept?: KeptTerms | undefined;
  onRegistered: (payment: RegisteredPayment, kept: KeptTerms) => void;
};
export function usePaymentForm(input: PaymentFormInput): PaymentFormState {
  const [manualDraft, dispatch] = useReducer(paymentDraftReducer, input, seedDraft);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [touched, setTouched] = useState(false);

  const methods = trpc.finance.paymentMethods.useQuery();
  const confirmation = usePaymentConfirmation((payment) => {
    // Nothing can change the draft once it is sent, so it still says what was registered.
    const { date, method, externalFinancing } = draft;
    input.onRegistered(payment, { date, method, externalFinancing });
  });
  const edited = (): void => {
    setTouched(true);
    setError(null);
    confirmation.forget();
  };
  const proofEditor = usePaymentProofEditor(confirmation.locked, edited);
  const { draft, preview, ...quote } = useSuggestedDraft(manualDraft, {
    methods: methods.data,
    proofs: proofEditor.proofs,
  });
  const change = paymentDraftDispatch({ locked: confirmation.locked, edited, dispatch });
  const submit = createPaymentSubmit({
    draft,
    proofs: proofEditor.proofs,
    methods: methods.data ?? [],
    preview,
    previewPending: !quote.ready,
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
    preview,
    loading: quote.loading,
    error: paymentFormError({
      error,
      confirmationError: confirmation.error,
      previewError: quote.failed,
    }),
    submitting: confirmation.submitting,
    uncertain: confirmation.uncertain,
    signedOut: confirmation.signedOut || quote.signedOut || isSignedOut(methods.error),
    touched,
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
    refresh: paymentRefresh({ setError, confirmation, retry: quote.retry, methods }),
  };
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
  edited,
  dispatch,
}: {
  locked: boolean;
  edited: () => void;
  dispatch: Dispatch<DraftAction>;
}): Dispatch<DraftAction> {
  return (action) => {
    if (locked) return;
    edited();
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
  retry,
  methods,
}: {
  setError: (error: string | null) => void;
  confirmation: ReturnType<typeof usePaymentConfirmation>;
  retry: () => void;
  methods: ReturnType<typeof trpc.finance.paymentMethods.useQuery>;
}): () => void {
  return () => {
    setError(null);
    confirmation.clearError();
    retry();
    void methods.refetch();
  };
}

function usePaymentProofEditor(
  locked: boolean,
  edited: () => void,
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
      edited();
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
    const command = buildCommand(draft, preview);
    confirmation.send({ command, proofs, summary: registeredPayment(command, draft) });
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
  return (
    proofError ||
    methodError ||
    tooManyChargesError(draft) ||
    settledChargeError(draft, preview) ||
    paymentDraftError(draft, preview)
  );
}

/** The page and the search stop at the limit; whatever gets past them is not cut in silence. */
function tooManyChargesError({ items }: PaymentDraft): string | null {
  const excess = items.length - MAX_PAYMENT_INSTALLMENTS;
  return excess > 0
    ? formatMessage(copyPt.formatPayTakeOffExcess, MAX_PAYMENT_INSTALLMENTS, excess)
    : null;
}

/** Somebody else received it since it was picked: there is no amount that would be right. */
function settledChargeError(draft: PaymentDraft, preview: PreviewRow[]): string | null {
  const settled = draft.items.find(({ row }) =>
    preview.some(
      ({ installmentId, line }) =>
        installmentId === row.installmentId && line?.quote.settlementCents === 0,
    ),
  );
  return settled
    ? formatMessage(
        copyPt.formatPayTakeOffSettled,
        chargeLabel(settled.row),
        studentNames(settled.row),
      )
    : null;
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

function seedDraft({ rows, kept }: PaymentFormInput): PaymentDraft {
  const draft = initialPaymentDraft(rows, paymentDateLabel(businessDate(new Date())));
  // The kept date is still a suggestion: a proof attached to the next payment can correct it.
  return kept ? { ...draft, ...kept, methodEdited: true } : draft;
}

function buildCommand(draft: PaymentDraft, preview: PreviewRow[]): PaymentOperationInput {
  return {
    operationId: crypto.randomUUID(),
    date: parseDateBR(draft.date) ?? "",
    method: draft.method,
    receipts: draftReceipts(draft, preview),
  };
}
