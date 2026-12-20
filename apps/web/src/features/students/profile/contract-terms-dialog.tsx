"use client";
import copyPt from "../../../i18n/pt";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button, Field, FieldError, Input, Label, toastManager } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import type { ContractTermsPatch } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { UnitField } from "~/features/settings/settings-sections";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import {
  TERM_GROUPS,
  isMoneyTerm,
  termChanges,
  termForm,
  termsPatch,
  type ContractTerms,
  type TermErrors,
  type TermField,
  type TermForm,
} from "./contract-terms-model";
import styles from "./contract-terms-dialog.module.css";

type Preview = RouterOutputs["finance"]["previewContractRestructure"];
const FORM_ID = "contract-terms";
const FIRST_FIELD = "baseMonthlyAmountCents";
const MIN_REASON = 5;

/** Changes one contract's copied school terms: edit, preview what changes, confirm with a reason. */
export function ContractTermsDialog({
  contractId,
  onClose,
}: {
  contractId: string;
  onClose: () => void;
}): ReactElement {
  const terms = trpc.finance.contractTerms.useQuery(
    { contractId },
    { retry: false, refetchOnWindowFocus: false },
  );
  if (terms.data)
    return <TermsEditor contractId={contractId} terms={terms.data} onClose={onClose} />;
  return (
    <TaskDialog
      title={copyPt.editContractTerms}
      description={copyPt.editContractTermsDescription}
      size="medium"
      onClose={onClose}
      pending={false}
      formId={`${FORM_ID}-loading`}
      firstField={FIRST_FIELD}
      submitLabel={copyPt.reviewContractTerms}
      submitDisabled
      error={terms.error?.message}
    >
      {terms.isPending ? (
        <FinancialDialogLoading />
      ) : (
        <Button variant="secondary" size="sm" onClick={() => void terms.refetch()}>
          <RefreshCw aria-hidden /> {copyPt.tryAgain2}
        </Button>
      )}
    </TaskDialog>
  );
}

function TermsEditor({
  contractId,
  terms,
  onClose,
}: {
  contractId: string;
  terms: ContractTerms;
  onClose: () => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const [form, setForm] = useState<TermForm>(() => termForm(terms));
  const [errors, setErrors] = useState<TermErrors>({});
  const [review, setReview] = useState<{ preview: Preview; patch: ContractTermsPatch } | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  const confirm = trpc.finance.confirmContractRestructure.useMutation({
    onSuccess: async () => {
      await utils.finance.invalidate();
      toastManager.add({ title: copyPt.contractTermsSaved, type: "success" });
      onClose();
    },
  });
  const pending = loading || confirm.isPending;

  async function preview(): Promise<void> {
    const next = termsPatch(terms, form);
    setErrors(next.errors);
    if (Object.keys(next.errors).length > 0) return;
    if (Object.keys(next.patch).length === 0) {
      setError(copyPt.contractTermsUnchanged);
      return;
    }
    setError(undefined);
    setLoading(true);
    try {
      const operations = [{ type: "SET_TERMS" as const, terms: next.patch }];
      const result = await utils.finance.previewContractRestructure.fetch({
        contractId,
        operations,
      });
      setReview({ preview: result, patch: next.patch });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!review) {
      void preview();
      return;
    }
    confirm.mutate({
      contractId,
      operations: [{ type: "SET_TERMS", terms: review.patch }],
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

  return (
    <TaskDialog
      title={copyPt.editContractTerms}
      description={copyPt.editContractTermsDescription}
      size="medium"
      onClose={onClose}
      onBack={review ? back : undefined}
      pending={pending}
      formId={FORM_ID}
      firstField={review ? "contract-terms-reason" : FIRST_FIELD}
      submitLabel={review ? copyPt.confirmContractTerms : copyPt.reviewContractTerms}
      submitIcon={review ? undefined : <ArrowRight aria-hidden="true" />}
      submitDisabled={Boolean(review) && reason.trim().length < MIN_REASON}
      error={error ?? confirm.error?.message}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid gap-6">
        {review ? (
          <TermsReview preview={review.preview} reason={reason} onReason={setReason} />
        ) : (
          <TermsFields
            form={form}
            errors={errors}
            disabled={pending}
            onChange={(name, value) => setForm((current) => ({ ...current, [name]: value }))}
          />
        )}
      </form>
    </TaskDialog>
  );
}

function TermsFields({
  form,
  errors,
  disabled,
  onChange,
}: {
  form: TermForm;
  errors: TermErrors;
  disabled: boolean;
  onChange: (name: keyof TermForm, value: string) => void;
}): ReactElement {
  return (
    <>
      {TERM_GROUPS.map((group) => (
        <fieldset key={group.label} className={styles.group} disabled={disabled}>
          <legend className={styles.legend}>{group.label}</legend>
          {group.fields.map((field) => (
            <TermInput
              key={field.name}
              field={field}
              value={form[field.name]}
              error={errors[field.name]}
              onChange={(value) => onChange(field.name, value)}
            />
          ))}
        </fieldset>
      ))}
      <NarrativeField
        name="scholarshipAgreement"
        label={copyPt.scholarshipAgreement}
        rows={2}
        value={form.scholarshipAgreement}
        onChange={(value) => onChange("scholarshipAgreement", value)}
        placeholder=""
        error={errors.scholarshipAgreement}
      />
    </>
  );
}

function TermInput({
  field,
  value,
  error,
  onChange,
}: {
  field: TermField;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}): ReactElement {
  const unit = isMoneyTerm(field.name) ? "R$" : "%";
  return (
    <Field name={field.name} className={styles.row}>
      <Label htmlFor={field.name}>
        {field.label} <span className="sr-only">({unit})</span>
      </Label>
      <UnitField unit={unit}>
        <Input
          id={field.name}
          name={field.name}
          autoComplete="off"
          inputMode="decimal"
          invalid={error !== undefined}
          size="compact-responsive"
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </UnitField>
      <FieldError match={error !== undefined}>{error}</FieldError>
    </Field>
  );
}

function TermsReview({
  preview,
  reason,
  onReason,
}: {
  preview: Preview;
  reason: string;
  onReason: (value: string) => void;
}): ReactElement {
  const changes = termChanges(preview.terms.before, preview.terms.after);
  return (
    <>
      <table className={styles.changes} aria-label={copyPt.contractTermsChangesLabel}>
        <thead>
          <tr>
            <th scope="col">{copyPt.contractTermsChangesLabel}</th>
            <th scope="col">{copyPt.contractTermsBefore}</th>
            <th scope="col">{copyPt.contractTermsAfter}</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <tr key={change.name}>
              <th scope="row">{change.label}</th>
              <td>{change.before}</td>
              <td>{change.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <NarrativeField
        name="contract-terms-reason"
        label={copyPt.contractTermsReason}
        value={reason}
        onChange={onReason}
        placeholder={copyPt.contractTermsReasonHint}
      />
    </>
  );
}
