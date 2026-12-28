"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { Button, toastManager } from "@lazuli/ui";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { ChargeFields } from "./charge-fields";
import { chargeErrors, chargeValues, draftFromRows, type ChargeDraft } from "./charge-form-model";
import { ChargeFormFooter } from "./charge-form-parts";
import type { ChargeEdit } from "./charge-rules";
import { focusUnsettledDate } from "./date-field";
import { RecordDialog, RecordDialogBody, useArrivalFocus } from "./record-dialog";
import { useCommandId } from "./use-command-id";
import styles from "./charge-form.module.css";

const FORM_ID = "edit-charge";
const MOST_ROWS = 50;

type Props = {
  studentId: string;
  row: FinanceInstallmentRow;
  name: string;
  edit: Exclude<ChargeEdit, { kind: "installment" }>;
  today: string;
  onClose: () => void;
};

/** Changes a fee, a book on its own or an ad hoc charge, all of its installments at once. */
export function EditChargeDialog(props: Props): ReactElement {
  const { row, studentId, onClose } = props;
  const [busy, setBusy] = useState(false);
  const several = row.scheduleTotal > 1;
  // The list is paginated, so the other installments of this charge may be on another page.
  const query = trpc.finance.installments.useQuery(
    { studentId, view: "all", page: 1, pageSize: MOST_ROWS, origins: [row.origin] },
    { enabled: several, staleTime: 0, refetchOnWindowFocus: false },
  );
  const found =
    query.data?.view === "all"
      ? query.data.rows.filter((item) => item.orderId === row.orderId)
      : [];
  const rows = several ? found : [row];
  const ready = rows.length === row.scheduleTotal && !query.isFetching;
  return (
    <RecordDialog
      open
      title={copyPt.editCharge}
      description={props.name}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {ready ? (
        <EditForm {...props} initial={draftFromRows(rows)} onBusy={setBusy} />
      ) : (
        <RecordDialogBody>
          {query.isFetching ? (
            <FinancialDialogLoading />
          ) : (
            <p role="alert">
              {copyPt.chargeEditLoadFailed}{" "}
              <Button variant="link" size="inline" onClick={() => void query.refetch()}>
                {copyPt.tryAgain2}
              </Button>
            </p>
          )}
        </RecordDialogBody>
      )}
    </RecordDialog>
  );
}

type OrderChange = Parameters<ReturnType<typeof trpc.finance.updateOrder.useMutation>["mutate"]>[0];
/** The charge as it will be, and as it was seen when the form opened. */
function orderChange(
  { studentId, row }: Pick<Props, "studentId" | "row">,
  { draft, initial }: { draft: ChargeDraft; initial: ChargeDraft },
): OrderChange {
  return {
    orderId: row.orderId,
    kind: row.origin,
    beneficiaryStudentIds: [studentId],
    ...chargeValues(draft),
    description: draft.description.trim() || null,
    seen: {
      ...chargeValues(initial),
      kind: row.origin,
      beneficiaryStudentId: row.beneficiaries[0]?.studentId ?? null,
      description: row.description ?? null,
    },
  };
}

function EditForm({
  studentId,
  row,
  edit,
  today,
  initial,
  onClose,
  onBusy,
}: Props & { initial: ChargeDraft; onBusy: (busy: boolean) => void }): ReactElement {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const options = {
    onSuccess: async (): Promise<void> => {
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      toastManager.add({ title: copyPt.updatedCollection, type: "success" });
      onClose();
    },
    onMutate: () => onBusy(true),
    onError: () => onBusy(false),
  };
  const order = trpc.finance.updateOrder.useMutation(options);
  const fee = trpc.finance.setContractEnrollmentFee.useMutation(options);
  const commandId = useCommandId();
  const pending = order.isPending || fee.isPending;
  const errors = chargeErrors(draft, row.origin);
  useArrivalFocus();

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setTried(true);
    if (pending || Object.keys(errors).length > 0 || focusUnsettledDate(event.currentTarget))
      return;
    if (edit.kind === "fee") {
      const values = chargeValues(draft);
      const seen = chargeValues(initial);
      const change = {
        contractId: edit.contractId,
        fee: { amountCents: values.principalAmountCents, dueDate: values.firstDueDate },
        seen: { amountCents: seen.principalAmountCents, dueDate: seen.firstDueDate },
      };
      fee.mutate({ ...change, commandId: commandId(change) });
    } else order.mutate(orderChange({ studentId, row }, { draft, initial }));
  }
  return (
    <>
      <RecordDialogBody>
        <form id={FORM_ID} noValidate onSubmit={submit}>
          <fieldset disabled={pending} className={styles.form}>
            <ChargeFields
              kind={row.origin}
              draft={draft}
              errors={tried ? errors : {}}
              today={today}
              single={edit.kind === "fee"}
              onChange={(patch) => setDraft((now) => ({ ...now, ...patch }))}
            />
          </fieldset>
        </form>
      </RecordDialogBody>
      <ChargeFormFooter
        formId={FORM_ID}
        submitLabel={copyPt.saveCharge}
        pending={pending}
        error={order.error?.message ?? fee.error?.message}
      />
    </>
  );
}
