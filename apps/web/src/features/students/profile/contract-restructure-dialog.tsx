"use client";
import copyPt from "../../../i18n/pt";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button, toastManager } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { TaskDialog } from "~/features/shared/task-form";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import {
  EMPTY_DRAFT,
  draftOperations,
  draftTotal,
  type DraftErrors,
  type RestructureDraft,
  type RestructureInput,
  type RestructureSource,
} from "./contract-restructure-model";
import { RestructureFields } from "./contract-restructure-fields";
import { RestructureReview, RestructureTotal } from "./contract-restructure-review";

type Preview = RouterOutputs["finance"]["previewContractRestructure"];
type Contract = { id: string; startsOn: string | null; endsOn: string | null };
const FORM_ID = "contract-restructure";
const MIN_REASON = 5;

/** Moves, resizes, removes or adds tuition installments of one contract, past ones included. */
export function ContractRestructureDialog({
  contract,
  onClose,
}: {
  studentId: string;
  contract: Contract;
  onClose: () => void;
}): ReactElement {
  // Amounts owed change with payments and with the day, so a cached schedule is never edited.
  const rows = trpc.finance.contractRestructureSchedule.useQuery(
    { contractId: contract.id },
    { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
  );
  if (rows.data)
    return <RestructureEditor contract={contract} schedule={rows.data} onClose={onClose} />;
  return (
    <TaskDialog
      title={copyPt.restructureContract}
      size="wide"
      onClose={onClose}
      pending={false}
      formId={`${FORM_ID}-loading`}
      firstField={FORM_ID}
      submitLabel={copyPt.restructureReview}
      submitDisabled
      error={rows.isFetching ? undefined : rows.error?.message}
    >
      {rows.isFetching ? (
        <FinancialDialogLoading />
      ) : (
        <Button variant="secondary" size="sm" onClick={() => void rows.refetch()}>
          <RefreshCw aria-hidden /> {copyPt.tryAgain2}
        </Button>
      )}
    </TaskDialog>
  );
}

type Flow = {
  review: { preview: Preview; input: RestructureInput } | null;
  preview: (input: RestructureInput) => Promise<void>;
  apply: (reason: string) => void;
  back: () => void;
  /** Reads the contract again with the same request, after it changed under this review. */
  refresh: () => void;
  calculating: boolean;
  pending: boolean;
  error: string | undefined;
};

function useRestructure(contract: Contract, onClose: () => void): Flow {
  const utils = trpc.useUtils();
  const [review, setReview] = useState<{ preview: Preview; input: RestructureInput } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  const confirm = trpc.finance.confirmContractRestructure.useMutation({
    onSuccess: async () => {
      await utils.finance.invalidate();
      toastManager.add({ title: copyPt.restructureSaved, type: "success" });
      onClose();
    },
  });
  async function preview(input: RestructureInput): Promise<void> {
    setError(undefined);
    setLoading(true);
    try {
      // A cached preview carries an old version and could never be confirmed.
      const result = await utils.finance.previewContractRestructure.fetch(
        { contractId: contract.id, ...input },
        { staleTime: 0 },
      );
      setReview({ preview: result, input });
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_));
    } finally {
      setLoading(false);
    }
  }
  function apply(reason: string): void {
    if (!review) return;
    confirm.mutate({
      contractId: contract.id,
      ...review.input,
      version: review.preview.version,
      commandId,
      reason: reason.trim(),
    });
  }
  function back(): void {
    setReview(null);
    confirm.reset();
    setCommandId(crypto.randomUUID());
  }
  function refresh(): void {
    if (!review) return;
    confirm.reset();
    void utils.finance.contractRestructureSchedule.invalidate();
    void preview(review.input);
  }
  return {
    review,
    preview,
    apply,
    back,
    refresh,
    calculating: loading,
    pending: loading || confirm.isPending,
    error: error ?? confirm.error?.message,
  };
}

function RestructureEditor({
  contract,
  schedule,
  onClose,
}: {
  contract: Contract;
  schedule: Pick<RestructureSource, "rows" | "orderId">;
  onClose: () => void;
}): ReactElement {
  const [draft, setDraft] = useState<RestructureDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [reason, setReason] = useState("");
  const flow = useRestructure(contract, onClose);

  const source = { ...schedule, endsOn: contract.endsOn };
  const total = previewTotal(flow.review?.preview) ?? draftTotal(draft, source);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flow.review) {
      flow.apply(reason);
      return;
    }
    const next = draftOperations(draft, source);
    setErrors(next.errors);
    if (Object.keys(next.errors).length === 0) void flow.preview(next.input);
  }

  return (
    <TaskDialog
      title={copyPt.restructureContract}
      description={contractTerm(contract)}
      size="wide"
      onClose={onClose}
      onBack={flow.review ? flow.back : undefined}
      pending={flow.pending}
      pendingLabel={pendingLabel(flow)}
      formId={FORM_ID}
      firstField={flow.review ? "restructure-reason" : FORM_ID}
      submitLabel={flow.review ? copyPt.restructureConfirm : copyPt.restructureReview}
      submitIcon={flow.review ? undefined : <ArrowRight aria-hidden="true" />}
      submitDisabled={Boolean(flow.review) && reason.trim().length < MIN_REASON}
      error={flow.error}
      footerSummary={<RestructureTotal total={total} />}
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={submit}
        className="grid gap-6"
        aria-busy={flow.calculating}
      >
        {flow.review ? (
          <ReviewStep
            flow={flow}
            preview={flow.review.preview}
            reason={reason}
            onReason={setReason}
          />
        ) : (
          <fieldset className="grid min-w-0 gap-6" disabled={flow.pending}>
            <RestructureFields
              rows={schedule.rows}
              draft={draft}
              errors={errors}
              endsOn={contract.endsOn}
              onChange={setDraft}
            />
          </fieldset>
        )}
      </form>
    </TaskDialog>
  );
}

function pendingLabel({ calculating, review }: Flow): string {
  if (!calculating) return copyPt.savingEllipsis;
  return review ? copyPt.restructureRecalculating : copyPt.restructureCalculating;
}

function ReviewStep({
  flow,
  ...review
}: { flow: Flow } & Parameters<typeof RestructureReview>[0]): ReactElement {
  return (
    <>
      <RestructureReview {...review} />
      {flow.error && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="justify-self-start"
          disabled={flow.pending}
          onClick={flow.refresh}
        >
          <RefreshCw aria-hidden /> {copyPt.restructureRecalculate}
        </Button>
      )}
    </>
  );
}

/** Tuition only: this dialog never changes material charges. */
function previewTotal(
  preview: Preview | undefined,
): { beforeCents: number; afterCents: number } | null {
  const orders = preview?.orders ?? [];
  if (orders.length === 0) return null;
  return {
    beforeCents: orders.reduce((sum, order) => sum + order.beforeCents, 0),
    afterCents: orders.reduce((sum, order) => sum + order.afterCents, 0),
  };
}

function contractTerm({ startsOn, endsOn }: Contract): string {
  return `${copyPt.contract} ${startsOn ? formatDateOnlyBR(startsOn) : "—"} → ${endsOn ? formatDateOnlyBR(endsOn) : "—"}`;
}
