"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { contractName } from "./contract-line";
import { RestructureReview, RestructureTotal } from "./contract-restructure-review";
import { ScheduleFields } from "./contract-schedule-fields";
import {
  resultingEnd,
  scheduleInput,
  scheduleSummary,
  scheduleTotal,
  startSchedule,
  type ScheduleLine,
  type ScheduleSource,
} from "./contract-schedule-model";
import { TermsChanges, TermsFields } from "./contract-terms-fields";
import {
  termForm,
  termsPatch,
  type ContractTerms,
  type TermErrors,
  type TermForm,
} from "./contract-terms-model";
import { focusUnsettledDate } from "./date-field";
import type { StudentContract } from "./student-contracts-model";
import { useContractChange } from "./use-contract-change";

const FORM_ID = "contract-editor";
const REASON = "contract-editor-reason";

type Props = { contract: StudentContract; today: string; onClose: () => void };

/** Everything a contract lets staff change, in one place: installments, dates, end and terms. */
export function ContractEditorDialog(props: Props): ReactElement {
  const { contract, onClose } = props;
  const options = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false };
  // Amounts owed change with payments and with the day, so a cached schedule is never edited.
  const schedule = trpc.finance.contractRestructureSchedule.useQuery(
    { contractId: contract.id },
    options,
  );
  const terms = trpc.finance.contractTerms.useQuery({ contractId: contract.id }, options);
  if (schedule.data && terms.data)
    return (
      <Editor
        {...props}
        source={{ ...schedule.data, endsOn: contract.endsOn }}
        terms={terms.data}
      />
    );
  const loading = schedule.isFetching || terms.isFetching;
  return (
    <TaskDialog
      title={copyPt.editContract}
      description={contractName(contract)}
      size="wide"
      onClose={onClose}
      pending={false}
      formId={`${FORM_ID}-loading`}
      firstField={FORM_ID}
      submitLabel={copyPt.scheduleReview}
      submitDisabled
      error={loading ? undefined : (schedule.error ?? terms.error)?.message}
    >
      {loading ? (
        <FinancialDialogLoading />
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void Promise.all([schedule.refetch(), terms.refetch()])}
        >
          <RefreshCw aria-hidden /> {copyPt.tryAgain2}
        </Button>
      )}
    </TaskDialog>
  );
}

type Tab = "installments" | "terms";
type EditorProps = Props & { source: ScheduleSource; terms: ContractTerms };

function Editor({ contract, today, onClose, source, terms }: EditorProps): ReactElement {
  const [tab, setTab] = useState<Tab>("installments");
  const [lines, setLines] = useState<ScheduleLine[]>(() => startSchedule(source.rows));
  const [typedEnd, setTypedEnd] = useState<string | null>(null);
  const [form, setForm] = useState<TermForm>(() => termForm(terms));
  const [errors, setErrors] = useState<TermErrors>({});
  const [tried, setTried] = useState(false);
  const [nothing, setNothing] = useState(false);
  const [reason, setReason] = useState("");
  const change = useContractChange(contract.id, { saved: copyPt.scheduleSaved, onSaved: onClose });
  const endsOn = typedEnd ?? resultingEnd(lines, source);
  const summary = scheduleSummary(lines, source, endsOn);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (change.pending) return;
    if (change.review) {
      // The server asks for a reason on larger changes; the summary is one when none is written.
      change.save(change.review, reason.trim() || summary || copyPt.editContractTerms);
      return;
    }
    setTried(true);
    if (focusUnsettledDate(event.currentTarget)) return;
    if (lines.some((line) => !line.cents)) {
      setTab("installments");
      return;
    }
    const next = termsPatch(terms, form);
    setErrors(next.errors);
    if (Object.keys(next.errors).length > 0) {
      setTab("terms");
      return;
    }
    const input = scheduleInput(lines, source, endsOn);
    if (Object.keys(next.patch).length > 0)
      input.operations.push({ type: "SET_TERMS", terms: next.patch });
    const empty = input.operations.length === 0 && !input.extendEndsOn;
    setNothing(empty);
    if (!empty) void change.prepare(input);
  }

  return (
    <TaskDialog
      title={copyPt.editContract}
      description={contractName(contract)}
      size="wide"
      onClose={onClose}
      onBack={change.review ? change.back : undefined}
      pending={change.pending}
      formId={FORM_ID}
      firstField={change.review ? REASON : FORM_ID}
      submitLabel={change.review ? copyPt.scheduleSave : copyPt.scheduleReview}
      pendingLabel={change.review ? copyPt.savingEllipsis : copyPt.restructureCalculating}
      submitIcon={change.review ? undefined : <ArrowRight aria-hidden="true" />}
      error={change.error ?? (nothing ? copyPt.scheduleNothingChanged : undefined)}
      footerSummary={
        <div>
          {summary && <p className="pt-3 text-control font-medium">{summary}</p>}
          <RestructureTotal total={scheduleTotal(lines, source)} />
        </div>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid grid-cols-1 gap-5 pt-4">
        {change.review ? (
          <>
            <RestructureReview preview={change.review.preview} />
            <TermsChanges {...change.review.preview.terms} />
            <NarrativeField
              name={REASON}
              label={copyPt.scheduleReasonOptional}
              rows={2}
              value={reason}
              onChange={setReason}
              placeholder={copyPt.scheduleReasonHint}
            />
          </>
        ) : (
          <>
            <SegmentedControl
              size="sm"
              className="justify-self-start"
              aria-label={copyPt.editContract}
              value={tab}
              onValueChange={(next) => next && setTab(next as Tab)}
            >
              <SegmentedControlItem value="installments">
                {copyPt.installments}
              </SegmentedControlItem>
              <SegmentedControlItem value="terms">
                {copyPt.editContractTermsTab}
              </SegmentedControlItem>
            </SegmentedControl>
            {tab === "installments" ? (
              <fieldset className="min-w-0" disabled={change.pending}>
                <ScheduleFields
                  {...{ lines, source, today, tried }}
                  endsOn={typedEnd}
                  onLines={(next) => {
                    setNothing(false);
                    setLines(next);
                  }}
                  onEndsOn={setTypedEnd}
                />
              </fieldset>
            ) : (
              <TermsFields
                form={form}
                errors={errors}
                disabled={change.pending}
                onChange={(name, value) => {
                  setNothing(false);
                  setForm((now) => ({ ...now, [name]: value }));
                }}
              />
            )}
          </>
        )}
      </form>
    </TaskDialog>
  );
}
