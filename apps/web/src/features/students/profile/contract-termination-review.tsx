import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Checkbox, Field, Input, Label } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import type { TerminationViewProps } from "./contract-termination-view";

export function TerminationReview({ preview, state, amounts }: TerminationViewProps): ReactElement {
  const { draft } = state;
  return (
    <div className="grid min-w-0 content-start gap-4 text-sm">
      <dl className="grid gap-3">
        <Fact
          label={copyPt.terminationKind}
          value={
            draft.kind === "PAUSE" ? copyPt.terminationKindPause : copyPt.terminationKindWithdrawal
          }
        />
        <Fact
          label={copyPt.terminationEffectiveDate}
          value={formatDateOnlyBR(amounts.effectiveDate)}
        />
        {amounts.settlement.totalCents > 0 && (
          <Fact label={copyPt.terminationSettlementDue} value={draft.dueDate} />
        )}
        <Fact label={copyPt.terminationReason} value={draft.reason} />
      </dl>
      <Field className="content-start">
        <Label htmlFor="termination-confirmation-name">{copyPt.confirmStudentName}</Label>
        <p id="termination-confirmation-help" className="text-caption text-muted-foreground">
          {copyPt.enter} <strong className="text-foreground">{preview.studentName}</strong>{" "}
          {copyPt.toConfirmTermination}
        </p>
        <Input
          id="termination-confirmation-name"
          name="termination-confirmation-name"
          size="sm"
          autoComplete="off"
          autoFocus
          spellCheck={false}
          aria-describedby="termination-confirmation-help"
          value={state.confirmationName}
          onChange={(event) => state.setConfirmationName(event.target.value)}
          placeholder={copyPt.fullStudentName}
        />
      </Field>
      <label className="flex items-start gap-2">
        <Checkbox
          className="mt-0.5"
          checked={state.acknowledged}
          onCheckedChange={state.setAcknowledged}
        />
        <span>{copyPt.terminationAcknowledge}</span>
      </label>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="grid gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap break-words">{value}</dd>
    </div>
  );
}
