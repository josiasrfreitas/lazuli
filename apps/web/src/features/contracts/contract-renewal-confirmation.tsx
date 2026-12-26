"use client";
import { useId, type ReactElement } from "react";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, Checkbox } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import type { RenewalConfirmation } from "./contract-renewal-model";

/** Unusual terms are accepted once the person confirms the exact values. */
export function RenewalConfirmationNotice({
  confirmation,
  confirmed,
  invalid,
  onConfirm,
}: {
  confirmation: RenewalConfirmation;
  confirmed: boolean;
  invalid: boolean;
  onConfirm: (confirmed: boolean) => void;
}): ReactElement {
  const errorId = useId();
  return (
    <Alert role="group" variant="warning" aria-label={copyPt.valuesToConfirm}>
      <AlertIcon>
        <TriangleAlert aria-hidden="true" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>{copyPt.valuesToConfirm}</AlertTitle>
        {confirmation.warnings.map((warning) => (
          <AlertDescription key={warning}>{warning}</AlertDescription>
        ))}
        <AlertDescription>{confirmation.limits}</AlertDescription>
        <label className="mt-3 flex items-start gap-2 text-control font-medium">
          <Checkbox
            checked={confirmed}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            onCheckedChange={(checked) => onConfirm(checked)}
          />
          {confirmation.statement}
        </label>
        {invalid && (
          <p id={errorId} role="alert" className="mt-1 text-caption text-destructive">
            {copyPt.confirmTheValuesToFinishTheRenewal}
          </p>
        )}
      </AlertContent>
    </Alert>
  );
}
