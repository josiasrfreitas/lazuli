"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Undo2 } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { saoPauloDateOnly } from "@lazuli/domain";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import { UndoTreatmentDialog } from "./undo-treatment-dialog";
import { chargeLabel } from "~/features/installments/view-model";

const DATE_LENGTH = 10;
type HistoryRow = RouterOutputs["finance"]["treatmentHistory"][number];
const agreementDate = (value: Date): string => date(value.toISOString().slice(0, DATE_LENGTH));
export function StudentTreatments({ studentId }: { studentId: string }): ReactElement {
  const history = trpc.finance.treatmentHistory.useQuery({ studentId }, { staleTime: 0 });
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const current = currentTreatments(history.data ?? []);
  return (
    <section
      className="grid gap-3 border-t border-border pt-4"
      aria-label={copyPt.financialTreatment2}
    >
      <h2 className="text-h3 font-semibold text-heading">{copyPt.historyOfTreatatives}</h2>
      {history.isPending && (
        <div role="status" aria-label={copyPt.loadingTreatatives}>
          <InlineSkeleton className="h-4 w-48 max-w-full" />
        </div>
      )}
      {history.isError && (
        <div role="alert">
          {copyPt.couldNotLoadTreatises}{" "}
          <Button variant="link" size="inline" onClick={() => void history.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      )}
      {history.data?.length === 0 && (
        <p className="text-caption text-muted-foreground">
          {copyPt.noNegotiationsOrSuspensionsRegistered}
        </p>
      )}
      {history.data && (
        <ul className="grid gap-3">
          {history.data.map((row) => (
            <HistoryItem
              key={row.id}
              row={row}
              onUndo={current.has(row.id) ? () => setUndoingId(row.installmentId) : undefined}
            />
          ))}
        </ul>
      )}
      {undoingId && (
        <UndoTreatmentDialog
          installmentId={undoingId}
          studentId={studentId}
          onClose={() => setUndoingId(null)}
        />
      )}
    </section>
  );
}
/** The newest negotiation still in force on each installment: only that one can be undone. */
function currentTreatments(rows: HistoryRow[]): Set<string> {
  const newest = new Map<string, string>();
  for (const row of rows)
    if (!row.deletedAt && !newest.has(row.installmentId)) newest.set(row.installmentId, row.id);
  return new Set(newest.values());
}
function HistoryItem({
  row,
  onUndo,
}: {
  row: HistoryRow;
  onUndo: (() => void) | undefined;
}): ReactElement {
  const { kind, description } = row.installment.order;
  return (
    <li className="grid gap-1 border-b border-border pb-3">
      <p className="font-medium">
        {chargeLabel({ origin: kind, description })} {copyPt.bulletInstallment}{" "}
        {row.installment.sequenceNumber}
      </p>
      {row.newDueDate && (
        <p>
          {copyPt.suspensionLabel} {agreementDate(row.effectiveDate)} {copyPt.toLabel}{" "}
          {agreementDate(row.newDueDate)}
          {copyPt.dueDateLabel} {agreementDate(row.previousDueDate)} →{" "}
          {agreementDate(row.newDueDate)}.
        </p>
      )}
      {row.reductionCents > 0 && (
        <p>
          {copyPt.feesLabel} {money(row.previousChargesCents)} →{" "}
          {money(row.previousChargesCents - row.reductionCents)}.
        </p>
      )}
      <p className="whitespace-pre-wrap break-words">{row.reason}</p>
      <p className="text-caption text-muted-foreground">
        {row.actorName} · {agreementDate(row.effectiveDate)}
      </p>
      {row.deletedAt && (
        <div className="text-caption">
          <p>
            {formatMessage(
              copyPt.formatUndoneTreatment,
              row.undoneByName ?? "",
              date(saoPauloDateOnly(row.deletedAt)),
            )}
          </p>
          <p className="whitespace-pre-wrap break-words text-muted-foreground">{row.undoReason}</p>
        </div>
      )}
      {onUndo && (
        <Button className="justify-self-start" variant="link" size="inline" onClick={onUndo}>
          <Undo2 aria-hidden="true" /> {copyPt.undoTreatment}
        </Button>
      )}
    </li>
  );
}
