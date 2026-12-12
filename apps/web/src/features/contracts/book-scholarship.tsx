"use client";

import { useId, type ReactElement } from "react";
import { Field, Input, Label } from "@lazuli/ui";
import type { ContractMaterialInput } from "@lazuli/validators";
import { BookPercentField } from "./book-agreement";
import { withoutAmounts } from "./book-schedule-model";
import styles from "./material-plan.module.css";

const FULL_PERCENT = 100;

/** Scholarship is uncommon, so it stays folded until someone opens it or it is in use. */
export function BookScholarship({
  terms,
  change,
}: {
  terms: ContractMaterialInput;
  change: (terms: ContractMaterialInput) => void;
}): ReactElement {
  const id = useId();
  const percent = terms.scholarshipPct ?? 0;
  return (
    <details className={styles.scholarship} open={percent > 0 || undefined}>
      <summary>
        {percent > 0 ? `Bolsa de ${String(percent).replace(".", ",")}%` : "Aplicar bolsa"}
      </summary>
      <div className={styles.scholarshipFields}>
        <BookPercentField
          label="Bolsa (%)"
          placeholder="Ex.: 25"
          value={terms.scholarshipPct}
          maximum={FULL_PERCENT}
          change={(value) =>
            change({
              ...terms,
              scholarshipPct: value || undefined,
              scholarshipAgreement: value ? terms.scholarshipAgreement : undefined,
              schedule: terms.schedule && withoutAmounts(terms.schedule),
            })
          }
        />
        {percent > 0 && (
          <Field name={id + "-reason"} render={<div className={styles.reason} />}>
            <Label>Motivo da bolsa</Label>
            <Input
              size="xs"
              placeholder="Ex.: convênio com a escola"
              value={terms.scholarshipAgreement ?? ""}
              onChange={(event) => change({ ...terms, scholarshipAgreement: event.target.value })}
            />
          </Field>
        )}
      </div>
    </details>
  );
}
