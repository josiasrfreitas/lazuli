"use client";
import { useState, type FormEvent, type ReactElement } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Button, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { FinancialDialogLoading } from "~/features/financial-treatments/financial-dialog-loading";
import { NarrativeField, TaskDialog } from "~/features/shared/task-form";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import {
  AgreedAmount,
  agreedChange,
  isFree,
  withAgreedAmount,
  type AgreedChange,
} from "./contract-agreed-amount";
import { ConflictNotice, RefreshedNotice } from "./contract-conflict";
import { ContractHistory } from "./contract-history";
import { RestructureReview, RestructureTotal } from "./contract-restructure-review";
import { ScheduleFields } from "./contract-schedule-fields";
import {
  rebaseSchedule,
  resultingEnd,
  scheduleInput,
  scheduleSummary,
  scheduleTotal,
  startSchedule,
  type RestructureInput,
  type ScheduleLine,
  type ScheduleSource,
} from "./contract-schedule-model";
import { TermsChanges, TermsFields, TermsScopeField } from "./contract-terms-fields";
import {
  reachText,
  rebaseTerms,
  scopedPatch,
  termForm,
  termsPatch,
  type ContractTerms,
  type TermErrors,
  type TermForm,
  type TermsScope,
} from "./contract-terms-model";
import { focusUnsettledDate } from "./date-field";
import { useContractChange, type ContractBase } from "./use-contract-change";

const FORM_ID = "contract-editor";
const REASON = "contract-editor-reason";
const FULL_SCHOLARSHIP = 100;

export type ContractTab = "installments" | "terms" | "history";
type Props = {
  contractId: string;
  /** How the contract is told apart from the others. */
  name: string;
  /** What is open first. */
  tab?: ContractTab;
  today: string;
  onClose: () => void;
};

/** Everything a contract lets staff change, in one place: installments, dates, end and terms. */
export function ContractEditorDialog(props: Props): ReactElement {
  const { contractId, name, onClose } = props;
  const options = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false };
  // Amounts owed change with payments and with the day, so a cached schedule is never edited.
  const schedule = trpc.finance.contractRestructureSchedule.useQuery({ contractId }, options);
  const terms = trpc.finance.contractTerms.useQuery({ contractId }, options);
  if (schedule.data && terms.data)
    return <Editor {...props} base={{ source: schedule.data, terms: terms.data }} />;
  const loading = schedule.isFetching || terms.isFetching;
  return (
    <TaskDialog
      title={copyPt.editContract}
      description={name}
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

type Base = { source: ScheduleSource; terms: ContractTerms };
type EditorProps = Props & { base: Base };

function Editor({
  contractId,
  name,
  tab: first = "installments",
  today,
  onClose,
  base: opened,
}: EditorProps): ReactElement {
  // Held still while editing: a newer schedule only comes in when staff ask for it.
  const [base, setBase] = useState(opened);
  const { source, terms } = base;
  const [lost, setLost] = useState<number[] | null>(null);
  const [tab, setTab] = useState<ContractTab>(first);
  const [lines, setLines] = useState<ScheduleLine[]>(() => startSchedule(source.rows));
  const [typedEnd, setTypedEnd] = useState<string | null>(null);
  const [form, setForm] = useState<TermForm>(() => termForm(terms));
  const [errors, setErrors] = useState<TermErrors>({});
  const [tried, setTried] = useState(false);
  const [nothing, setNothing] = useState(false);
  const [reason, setReason] = useState("");
  const [scope, setScope] = useState<TermsScope>("UPCOMING");
  const [applied, setApplied] = useState(false);
  const change = useContractChange(contractId, {
    base,
    saved: copyPt.scheduleSaved,
    onSaved: onClose,
  });
  const endsOn = typedEnd ?? resultingEnd(lines, source);
  const { fixedDiscountCents } = source;
  const agreed: AgreedChange | null =
    change.review &&
    agreedChange(
      {
        before: change.review.preview.terms.before.monthlyAmountCents,
        after: change.review.preview.terms.after.monthlyAmountCents,
      },
      { fixedDiscountCents, today },
    );
  const reviewed = agreed && applied ? withAgreedAmount(lines, agreed) : lines;
  const reach = change.review?.preview.termsReach;
  const reached = reach && reachText(reach);
  // Once reviewed, the server has the last word on how far the term goes.
  const summary = scheduleSummary(
    reviewed,
    source,
    change.review ? change.review.preview.resultingEndsOn : endsOn,
  );

  function refresh({ source: to, terms: newTerms }: ContractBase): void {
    const next = rebaseSchedule(lines, { from: source, to });
    setLost(next.lost);
    setLines(next.lines);
    const current = newTerms ?? terms;
    setForm(rebaseTerms(form, { from: terms, to: current }));
    setBase({ source: to, terms: current });
    change.back();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (change.pending || change.conflict) return;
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
    const { patch } = next;
    // Nobody keeps paying after a full scholarship, unless staff say so in the review.
    const before = terms.monthlyAmountCents;
    const granted = agreedChange(
      { before, after: patch.scholarshipPct === FULL_SCHOLARSHIP ? 0 : before },
      { fixedDiscountCents, today },
    );
    const free = isFree(granted);
    const input = inputFor(free ? withAgreedAmount(lines, granted) : lines);
    const empty = input.operations.length === 0 && !input.extendEndsOn;
    setNothing(empty);
    setApplied(free);
    if (!empty) void change.prepare(input);
  }

  function inputFor(asked: readonly ScheduleLine[]): RestructureInput {
    const input = scheduleInput(asked, source, endsOn);
    const patch = scopedPatch({ before: terms, patch: termsPatch(terms, form).patch }, scope);
    if (Object.keys(patch).length > 0)
      input.operations.push({ type: "SET_TERMS", terms: patch, scope });
    return input;
  }

  /** Previewed again, so what is confirmed is always what the review shows. */
  async function apply(next: boolean): Promise<void> {
    if (!agreed) return;
    const input = inputFor(next ? withAgreedAmount(lines, agreed) : lines);
    if (await change.prepare(input)) setApplied(next);
  }

  return (
    <TaskDialog
      title={copyPt.editContract}
      description={name}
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
          <RestructureTotal total={scheduleTotal(reviewed, source)} />
        </div>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid grid-cols-1 gap-5 pt-4">
        {change.conflict && <ConflictNotice onRefresh={() => refresh(change.conflict!)} />}
        {lost && !change.conflict && !change.review && <RefreshedNotice lost={lost} />}
        {change.review ? (
          <>
            <RestructureReview preview={change.review.preview} />
            <TermsChanges {...change.review.preview.terms} />
            {reached && <p>{reached}</p>}
            {agreed && (
              <AgreedAmount
                {...{ lines, applied }}
                change={agreed}
                disabled={change.pending || change.conflict !== null}
                onApply={(next) => void apply(next)}
              />
            )}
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
              onValueChange={(next) => next && setTab(next as ContractTab)}
            >
              <SegmentedControlItem value="installments">
                {copyPt.installments}
              </SegmentedControlItem>
              <SegmentedControlItem value="terms">
                {copyPt.editContractTermsTab}
              </SegmentedControlItem>
              <SegmentedControlItem value="history">{copyPt.history}</SegmentedControlItem>
            </SegmentedControl>
            {tab === "history" && (
              <ContractHistory
                contractId={contractId}
                onUndone={async () => refresh(await change.current(base))}
              />
            )}
            {tab === "installments" && (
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
            )}
            {tab === "terms" && (
              <>
                <TermsFields
                  form={form}
                  fixedDiscountCents={fixedDiscountCents}
                  errors={errors}
                  disabled={change.pending}
                  onChange={(next) => {
                    setNothing(false);
                    setForm(next);
                  }}
                />
                <TermsScopeField
                  scope={scope}
                  disabled={change.pending}
                  onScope={(next) => {
                    setNothing(false);
                    setScope(next);
                  }}
                />
              </>
            )}
          </>
        )}
      </form>
    </TaskDialog>
  );
}
