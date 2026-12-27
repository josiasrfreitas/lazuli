"use client";
import copyPt from "../../../i18n/pt";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import {
  Button,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  toastManager,
} from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import type { ContractTermsPatch } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { UnitField } from "~/features/settings/settings-sections";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import {
  TERM_GROUPS,
  isMoneyTerm,
  reachText,
  scopedPatch,
  termChanges,
  termForm,
  termsPatch,
  type ContractTerms,
  type TermErrors,
  type TermField,
  type TermForm,
  type TermsScope,
} from "./contract-terms-model";
import { RestructureWarnings } from "./contract-restructure-review";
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

type Change = { patch: ContractTermsPatch; scope: TermsScope };
type Review = Change & { preview: Preview };
type TermsFlow = {
  review: Review | null;
  preview: (change: Change) => Promise<void>;
  apply: (reason: string) => void;
  back: () => void;
  pending: boolean;
  error: string | undefined;
};

/** Preview and confirm through the restructure API; going back starts a new command. */
function useTermsFlow(contractId: string, onClose: () => void): TermsFlow {
  const utils = trpc.useUtils();
  const [review, setReview] = useState<Review | null>(null);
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
  async function preview({ patch, scope }: Change): Promise<void> {
    setError(undefined);
    setLoading(true);
    try {
      // A cached preview carries an old version and could never be confirmed.
      const result = await utils.finance.previewContractRestructure.fetch(
        { contractId, operations: [{ type: "SET_TERMS", terms: patch, scope }] },
        { staleTime: 0 },
      );
      setReview({ preview: result, patch, scope });
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_));
    } finally {
      setLoading(false);
    }
  }
  function apply(reason: string): void {
    if (!review) return;
    confirm.mutate({
      contractId,
      operations: [{ type: "SET_TERMS", terms: review.patch, scope: review.scope }],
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

function TermsEditor({
  contractId,
  terms,
  onClose,
}: {
  contractId: string;
  terms: ContractTerms;
  onClose: () => void;
}): ReactElement {
  const [form, setForm] = useState<TermForm>(() => termForm(terms));
  const [errors, setErrors] = useState<TermErrors>({});
  const [unchanged, setUnchanged] = useState(false);
  const [scope, setScope] = useState<TermsScope>("UPCOMING");
  const [reason, setReason] = useState("");
  const flow = useTermsFlow(contractId, onClose);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flow.review) {
      flow.apply(reason);
      return;
    }
    const next = termsPatch(terms, form);
    const patch = scopedPatch({ before: terms, patch: next.patch }, scope);
    const changed = Object.keys(patch).length > 0;
    setErrors(next.errors);
    setUnchanged(!changed);
    if (Object.keys(next.errors).length === 0 && changed) void flow.preview({ patch, scope });
  }

  return (
    <TaskDialog
      title={copyPt.editContractTerms}
      description={copyPt.editContractTermsDescription}
      size="medium"
      onClose={onClose}
      onBack={flow.review ? flow.back : undefined}
      pending={flow.pending}
      formId={FORM_ID}
      firstField={flow.review ? "contract-terms-reason" : FIRST_FIELD}
      submitLabel={flow.review ? copyPt.confirmContractTerms : copyPt.reviewContractTerms}
      submitIcon={flow.review ? undefined : <ArrowRight aria-hidden="true" />}
      submitDisabled={Boolean(flow.review) && reason.trim().length < MIN_REASON}
      error={flow.error ?? (unchanged ? copyPt.contractTermsUnchanged : undefined)}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid gap-6">
        {flow.review ? (
          <TermsReview preview={flow.review.preview} reason={reason} onReason={setReason} />
        ) : (
          <>
            <TermsFields
              form={form}
              errors={errors}
              disabled={flow.pending}
              onChange={(name, value) => setForm((current) => ({ ...current, [name]: value }))}
            />
            <ScopeField scope={scope} disabled={flow.pending} onScope={setScope} />
          </>
        )}
      </form>
    </TaskDialog>
  );
}

function ScopeField({
  scope,
  disabled,
  onScope,
}: {
  scope: TermsScope;
  disabled: boolean;
  onScope: (scope: TermsScope) => void;
}): ReactElement {
  return (
    <div className="grid gap-2">
      <span className={styles.legend}>{copyPt.contractTermsScope}</span>
      <SegmentedControl
        aria-label={copyPt.contractTermsScope}
        value={scope}
        disabled={disabled}
        onValueChange={(value) => {
          if (value === "ALL" || value === "UPCOMING") onScope(value);
        }}
      >
        <SegmentedControlItem value="UPCOMING">{copyPt.contractTermsUpcoming}</SegmentedControlItem>
        <SegmentedControlItem value="ALL">{copyPt.contractTermsAll}</SegmentedControlItem>
      </SegmentedControl>
      <p className="text-sm text-muted-foreground">
        {scope === "ALL" ? copyPt.contractTermsAllHint : copyPt.contractTermsUpcomingHint}
      </p>
    </div>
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
    <Field name={field.name} render={<div className={styles.row} />}>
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
  const reach = preview.termsReach && reachText(preview.termsReach);
  return (
    <>
      <RestructureWarnings warnings={preview.warnings} />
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
      {reach && <p>{reach}</p>}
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
