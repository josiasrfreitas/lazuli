"use client";
import copyPt from "../../../i18n/pt";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button, toastManager } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { FINANCE_INSTALLMENTS_PAGE_SIZE_OPTIONS } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import {
  EMPTY_DRAFT,
  draftOperations,
  tuitionRows,
  type DraftErrors,
  type RestructureDraft,
  type RestructureInput,
  type ScheduleRow,
} from "./contract-restructure-model";
import { RestructureFields } from "./contract-restructure-fields";
import styles from "./contract-restructure.module.css";

type Preview = RouterOutputs["finance"]["previewContractRestructure"];
type Contract = { id: string; startsOn: string | null; endsOn: string | null };
const FORM_ID = "contract-restructure";
const MIN_REASON = 5;
const PAGE_SIZE =
  FINANCE_INSTALLMENTS_PAGE_SIZE_OPTIONS.at(-1) ?? FINANCE_INSTALLMENTS_PAGE_SIZE_OPTIONS[0];

/** Moves, removes or adds open tuition installments of one contract, past ones included. */
export function ContractRestructureDialog({
  studentId,
  contract,
  onClose,
}: {
  studentId: string;
  contract: Contract;
  onClose: () => void;
}): ReactElement {
  const rows = trpc.finance.installments.useQuery(
    {
      studentId,
      contractId: contract.id,
      view: "all",
      page: 1,
      pageSize: PAGE_SIZE,
      origins: ["TUITION"],
    },
    { retry: false, refetchOnWindowFocus: false },
  );
  if (rows.data?.view === "all")
    return (
      <RestructureEditor contract={contract} rows={tuitionRows(rows.data.rows)} onClose={onClose} />
    );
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
      error={rows.error?.message}
    >
      {rows.isPending ? (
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
      const result = await utils.finance.previewContractRestructure.fetch({
        contractId: contract.id,
        ...input,
      });
      setReview({ preview: result, input });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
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
  return {
    review,
    preview,
    apply,
    back,
    pending: loading || confirm.isPending,
    error: error ?? confirm.error?.message,
  };
}

function RestructureEditor({
  contract,
  rows,
  onClose,
}: {
  contract: Contract;
  rows: ScheduleRow[];
  onClose: () => void;
}): ReactElement {
  const [draft, setDraft] = useState<RestructureDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [reason, setReason] = useState("");
  const flow = useRestructure(contract, onClose);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flow.review) {
      flow.apply(reason);
      return;
    }
    const next = draftOperations(draft, { rows, endsOn: contract.endsOn });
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
      formId={FORM_ID}
      firstField={flow.review ? "restructure-reason" : FORM_ID}
      submitLabel={flow.review ? copyPt.restructureConfirm : copyPt.restructureReview}
      submitIcon={flow.review ? undefined : <ArrowRight aria-hidden="true" />}
      submitDisabled={Boolean(flow.review) && reason.trim().length < MIN_REASON}
      error={flow.error}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid gap-6">
        {flow.review ? (
          <RestructureReview preview={flow.review.preview} reason={reason} onReason={setReason} />
        ) : (
          <fieldset className="grid min-w-0 gap-6" disabled={flow.pending}>
            <RestructureFields
              rows={rows}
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

function contractTerm({ startsOn, endsOn }: Contract): string {
  return `${copyPt.contract} ${startsOn ? formatDateOnlyBR(startsOn) : "—"} → ${endsOn ? formatDateOnlyBR(endsOn) : "—"}`;
}

function RestructureReview({
  preview,
  reason,
  onReason,
}: {
  preview: Preview;
  reason: string;
  onReason: (value: string) => void;
}): ReactElement {
  return (
    <>
      {preview.resultingEndsOn !== preview.endsOn && preview.resultingEndsOn && (
        <p className={styles.hint}>
          {copyPt.restructureEndsOn}: {preview.endsOn ? formatDateOnlyBR(preview.endsOn) : "—"} →{" "}
          <strong>{formatDateOnlyBR(preview.resultingEndsOn)}</strong>
        </p>
      )}
      {preview.orders.map((order) => (
        <section
          key={order.orderId ?? order.materialName ?? order.kind}
          className={styles.section}
          aria-label={order.materialName ?? copyPt.tuitionPayments}
        >
          <h3 className={styles.heading}>
            {order.materialName ?? copyPt.tuitionPayments} · {money(order.beforeCents)} →{" "}
            {money(order.afterCents)}
          </h3>
          <ul className={styles.changes}>
            {order.removed.map((line) => (
              <li key={line.installmentId} data-change="removed">
                <span>
                  {copyPt.installment} {line.sequenceNumber} · {formatDateOnlyBR(line.dueDate)}
                </span>
                <s>{money(line.amountCents)}</s>
                {line.chargesCents > 0 && (
                  <span className={styles.locked}>
                    {copyPt.restructureChargesDropped} {money(line.chargesCents)}
                  </span>
                )}
              </li>
            ))}
            {order.added.map((line) => (
              <li key={`${line.sequenceNumber}-${line.dueDate}`} data-change="added">
                <span>
                  {copyPt.installment} {line.sequenceNumber} · {formatDateOnlyBR(line.dueDate)}
                </span>
                <strong>{money(line.amountCents)}</strong>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className={styles.hint}>{copyPt.restructurePaidKept}</p>
      <NarrativeField
        name="restructure-reason"
        label={copyPt.restructureReason}
        value={reason}
        onChange={onReason}
        placeholder={copyPt.contractTermsReasonHint}
      />
    </>
  );
}
