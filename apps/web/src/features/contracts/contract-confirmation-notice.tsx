"use client";
import { useEffect, useId, useRef, type ReactElement } from "react";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, Checkbox } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import type { ConfirmedTerms, ContractConfirmation } from "./contract-confirmation";

/** Unusual terms are accepted once the person confirms the exact values. */
export function ContractConfirmationNotice({
  confirmation,
  terms,
}: {
  confirmation: ContractConfirmation;
  terms: ConfirmedTerms;
}): ReactElement {
  const errorId = useId();
  const checkbox = useRef<HTMLElement>(null);
  const { key, times } = terms.asked;
  const invalid = key === confirmation.key;
  const seen = useRef(times);
  useEffect(() => {
    if (seen.current === times) return;
    seen.current = times;
    checkbox.current?.focus();
  }, [times]);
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
        {confirmation.limits && <AlertDescription>{confirmation.limits}</AlertDescription>}
        <label className="mt-3 flex items-start gap-2 text-control font-medium">
          <Checkbox
            ref={checkbox}
            checked={terms.confirmedKey === confirmation.key}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            onCheckedChange={(checked) => terms.confirm(checked ? confirmation.key : "")}
          />
          {confirmation.statement}
        </label>
        {invalid && (
          <p id={errorId} role="alert" className="mt-1 text-caption text-destructive">
            {copyPt.confirmTheValuesToFinish}
          </p>
        )}
      </AlertContent>
    </Alert>
  );
}
