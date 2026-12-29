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
  lacksAmount,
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
import { OnTimeWarning, TermsChanges, TermsFields, TermsScopeField } from "./contract-terms-fields";
import {
  reachText,
  rebaseTerms,
  scopedPatch,
  termForm,
  termsPatch,
  type RecordedTerms,
  type TermErrors,
  type TermForm,
  type TermsScope,
} from "./contract-terms-model";
import { focusUnsettledDate } from "./date-field";
import {
  useContractChange,
  type ContractBase,
  type ContractChange,
  type ContractReview,
} from "./use-contract-change";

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

type Base = { source: ScheduleSource; terms: RecordedTerms };
type EditorProps = Props & { base: Base };

/** What is being typed, from how the contract was when it opened. */
type Draft = {
  base: Base;
  lost: number[] | null;
  tab: ContractTab;
  lines: ScheduleLine[];
  typedEnd: string | null;
  form: TermForm;
  errors: TermErrors;
  tried: boolean;
  nothing: boolean;
  scope: TermsScope;
  /** The agreed amount also goes to what was already posted. */
  applied: boolean;
};
type SetDraft = (patch: Partial<Draft>) => void;
const draftOf = (base: Base, tab: ContractTab): Draft => ({
  base,
  lost: null,
  tab,
  lines: startSchedule(base.source.rows),
  typedEnd: null,
  form: termForm(base.terms),
  errors: {},
  tried: false,
  nothing: false,
  scope: "UPCOMING",
  applied: false,
});

const endOf = ({ typedEnd, lines, base }: Draft): string | null =>
  typedEnd ?? resultingEnd(lines, base.source);

/** Everything asked of the server, with these installments instead of the ones typed. */
function inputFor(draft: Draft, asked: readonly ScheduleLine[]): RestructureInput {
  const { base, form, scope } = draft;
  const { source, terms } = base;
  const input = scheduleInput(asked, { ...source, newEnd: endOf(draft) });
  const patch = scopedPatch({ before: terms, patch: termsPatch(terms, form).patch }, scope);
  if (Object.keys(patch).length > 0)
    input.operations.push({ type: "SET_TERMS", terms: patch, scope });
  return input;
}

/** The agreed amount the review changes, and whether it reaches what was already posted. */
function agreedIn(
  { preview }: ContractReview,
  { fixedDiscountCents, today }: { fixedDiscountCents: number; today: string },
): AgreedChange | null {
  const { before, after } = preview.terms;
  return agreedChange(
    { before: before.monthlyAmountCents, after: after.monthlyAmountCents },
    { fixedDiscountCents, today },
  );
}

/** What is asked now, or the tab with what stops it. */
function askedBy(
  draft: Draft,
  today: string,
): { stopped: Partial<Draft> } | { input: RestructureInput; free: boolean; empty: boolean } {
  const { base, lines, form } = draft;
  const { source, terms } = base;
  if (lines.some((line) => lacksAmount(line))) return { stopped: { tab: "installments" } };
  const { patch, errors } = termsPatch(terms, form);
  if (Object.keys(errors).length > 0) return { stopped: { tab: "terms", errors } };
  // Nobody keeps paying after a full scholarship, unless staff say so in the review.
  const before = terms.monthlyAmountCents;
  const granted = agreedChange(
    { before, after: patch.scholarshipPct === FULL_SCHOLARSHIP ? 0 : before },
    { fixedDiscountCents: source.fixedDiscountCents, today },
  );
  const free = isFree(granted);
  const input = inputFor(draft, free ? withAgreedAmount(lines, granted) : lines);
  return { input, free, empty: input.operations.length === 0 && !input.extendEndsOn };
}

type StepProps = Pick<
  Parameters<typeof TaskDialog>[0],
  "onBack" | "firstField" | "submitLabel" | "pendingLabel" | "submitIcon"
>;
/** The dialog reviews what the server answered, or goes on being filled in. */
function stepOf({ review, back }: ContractChange): StepProps {
  if (review)
    return {
      onBack: back,
      firstField: REASON,
      submitLabel: copyPt.scheduleSave,
      pendingLabel: copyPt.savingEllipsis,
      submitIcon: undefined,
    };
  return {
    onBack: undefined,
    firstField: FORM_ID,
    submitLabel: copyPt.scheduleReview,
    pendingLabel: copyPt.restructureCalculating,
    submitIcon: <ArrowRight aria-hidden="true" />,
  };
}

/** The same edits over the contract as it is now. */
function rebased(
  { base: { source, terms }, lines, form }: Draft,
  { source: to, terms: newTerms }: ContractBase,
): Partial<Draft> {
  const current = newTerms ?? terms;
  return {
    ...rebaseSchedule(lines, { from: source, to }),
    form: rebaseTerms(form, { from: terms, to: current }),
    base: { source: to, terms: current },
  };
}

function Totals({
  summary,
  total,
}: {
  summary: ReturnType<typeof scheduleSummary>;
  total: ReturnType<typeof scheduleTotal>;
}): ReactElement {
  return (
    <div>
      {summary && <p className="pt-3 text-control font-medium">{summary}</p>}
      <RestructureTotal total={total} />
    </div>
  );
}

function Editor(props: EditorProps): ReactElement {
  const { contractId, today, onClose } = props;
  // Held still while editing: a newer schedule only comes in when staff ask for it.
  const [draft, setDraft] = useState(() => draftOf(props.base, props.tab ?? "installments"));
  const set: SetDraft = (patch) => setDraft((now) => ({ ...now, ...patch }));
  const { base, lost, lines, applied } = draft;
  const { source } = base;
  const [reason, setReason] = useState("");
  const change = useContractChange(contractId, {
    base,
    saved: copyPt.scheduleSaved,
    onSaved: onClose,
  });
  const { review } = change;
  const { fixedDiscountCents } = source;
  const agreed = review && agreedIn(review, { fixedDiscountCents, today });
  const reviewed = agreed && applied ? withAgreedAmount(lines, agreed) : lines;
  // Once reviewed, the server has the last word on how far the term goes.
  const newEnd = review ? review.preview.resultingEndsOn : endOf(draft);
  const summary = scheduleSummary(reviewed, { ...source, newEnd });

  function refresh(to: ContractBase): void {
    set(rebased(draft, to));
    change.back();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (change.pending || change.conflict) return;
    if (review) {
      // The server asks for a reason on larger changes; the summary is one when none is written.
      change.save(review, reason.trim() || summary || copyPt.editContractTerms);
      return;
    }
    set({ tried: true });
    if (focusUnsettledDate(event.currentTarget)) return;
    const asked = askedBy(draft, today);
    if ("stopped" in asked) {
      set(asked.stopped);
      return;
    }
    set({ errors: {}, nothing: asked.empty, applied: asked.free });
    if (!asked.empty) void change.prepare(asked.input);
  }

  /** Previewed again, so what is confirmed is always what the review shows. */
  async function apply(next: boolean): Promise<void> {
    if (!agreed) return;
    const input = inputFor(draft, next ? withAgreedAmount(lines, agreed) : lines);
    if (await change.prepare(input)) set({ applied: next });
  }

  return (
    <TaskDialog
      title={copyPt.editContract}
      description={props.name}
      size="wide"
      onClose={onClose}
      pending={change.pending}
      formId={FORM_ID}
      {...stepOf(change)}
      error={change.error ?? (draft.nothing ? copyPt.scheduleNothingChanged : undefined)}
      footerSummary={<Totals summary={summary} total={scheduleTotal(reviewed, source)} />}
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="grid grid-cols-1 gap-5 pt-4">
        <Notices change={change} lost={lost} onRefresh={refresh} />
        {review ? (
          <Review
            {...{ lines, applied, agreed, change, reason, fixedDiscountCents }}
            byTotal={source.byTotal ?? false}
            onApply={(next) => void apply(next)}
            onReason={setReason}
            review={review}
          />
        ) : (
          <Tabs {...{ contractId, today, change, draft, set }} onRefresh={refresh} />
        )}
      </form>
    </TaskDialog>
  );
}

function Notices({
  change: { conflict, review },
  lost,
  onRefresh,
}: {
  change: ContractChange;
  lost: number[] | null;
  onRefresh: (to: ContractBase) => void;
}): ReactElement | null {
  if (conflict) return <ConflictNotice onRefresh={() => onRefresh(conflict)} />;
  return lost && !review ? <RefreshedNotice lost={lost} /> : null;
}

/** What the server made of it, before anything is saved. */
function Review({
  review: { preview },
  change,
  agreed,
  lines,
  applied,
  reason,
  fixedDiscountCents,
  byTotal,
  onApply,
  onReason,
}: {
  review: ContractReview;
  change: ContractChange;
  agreed: AgreedChange | null;
  lines: ScheduleLine[];
  applied: boolean;
  reason: string;
  fixedDiscountCents: number;
  byTotal: boolean;
  onApply: (applied: boolean) => void;
  onReason: (reason: string) => void;
}): ReactElement {
  const reached = preview.termsReach && reachText(preview.termsReach);
  return (
    <>
      <RestructureReview preview={preview} />
      {!byTotal && <OnTimeWarning fixedDiscountCents={fixedDiscountCents} terms={preview.terms} />}
      <TermsChanges {...preview.terms} totalLess={byTotal ? fixedDiscountCents : undefined} />
      {reached && <p>{reached}</p>}
      {agreed && (
        <AgreedAmount
          {...{ lines, applied, onApply }}
          change={agreed}
          disabled={change.pending || change.conflict !== null}
        />
      )}
      <NarrativeField
        name={REASON}
        label={copyPt.scheduleReasonOptional}
        rows={2}
        value={reason}
        onChange={onReason}
        placeholder={copyPt.scheduleReasonHint}
      />
    </>
  );
}

/** Installments, terms and history, one at a time. */
function Tabs({
  contractId,
  today,
  change,
  draft,
  set,
  onRefresh,
}: {
  contractId: string;
  today: string;
  change: ContractChange;
  draft: Draft;
  set: SetDraft;
  onRefresh: (to: ContractBase) => void;
}): ReactElement {
  const { base, tab, lines, typedEnd, tried, form, errors, scope } = draft;
  const { source } = base;
  return (
    <>
      <SegmentedControl
        size="sm"
        className="justify-self-start"
        aria-label={copyPt.editContract}
        value={tab}
        onValueChange={(next) => next && set({ tab: next as ContractTab })}
      >
        <SegmentedControlItem value="installments">{copyPt.installments}</SegmentedControlItem>
        <SegmentedControlItem value="terms">{copyPt.editContractTermsTab}</SegmentedControlItem>
        <SegmentedControlItem value="history">{copyPt.history}</SegmentedControlItem>
      </SegmentedControl>
      {tab === "history" && (
        <ContractHistory
          contractId={contractId}
          onUndone={async () => onRefresh(await change.current(base))}
        />
      )}
      {tab === "installments" && (
        <fieldset className="min-w-0" disabled={change.pending}>
          <ScheduleFields
            {...{ lines, source, today, tried }}
            endsOn={typedEnd}
            onLines={(next) => set({ nothing: false, lines: next })}
            onEndsOn={(iso) => set({ typedEnd: iso })}
          />
        </fieldset>
      )}
      {tab === "terms" && (
        <>
          <TermsFields
            form={form}
            fixedDiscountCents={source.fixedDiscountCents}
            byTotal={source.byTotal ?? false}
            errors={errors}
            disabled={change.pending}
            onChange={(next) => set({ nothing: false, form: next })}
          />
          <TermsScopeField
            scope={scope}
            disabled={change.pending}
            onScope={(next) => set({ nothing: false, scope: next })}
          />
        </>
      )}
    </>
  );
}
