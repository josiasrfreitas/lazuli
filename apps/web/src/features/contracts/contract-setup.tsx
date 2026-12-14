"use client";
import copyPt from "../../i18n/pt";
import { SemesterBooks } from "./semester-books";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type RefObject,
} from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import { ToastAlert, Button } from "@lazuli/ui";
import { parseDateBR } from "~/lib/masks";
import type { FormProps } from "./contract-form-fields";
import { contractInputFromFields, durationFromDates } from "./contract-form-model";
import type { ContractFormState, ContractOperation } from "./new-contract-state";
import { validatePrice } from "./new-contract-state";
import {
  firstInvalidStep,
  MAX_CONTRACT_MONTHS,
  setupSteps,
  setupTitles,
  setupTuitionPreview,
  setupValidation,
  stepForField,
  type SetupStep,
} from "./contract-setup-model";
import { useSetupMaterial, type SetupMaterial } from "./contract-setup-material";
import { SetupParties, SetupReview, SetupTuition } from "./contract-setup-sections";
import { SetupSummary } from "./contract-setup-summary";
import { booksScheduleIssue } from "./book-schedule-model";
import styles from "./contract-setup.module.css";
import { focusPanel } from "./contract-setup-focus";

type Props = {
  state: ContractFormState;
  fields?: FormProps["fields"];
  offer: ContractOperation["offer"];
  pending: boolean;
  studentKnown?: boolean;
  renewedFromId?: string;
  allowEnrollmentFee?: boolean;
  billingFirstDueDate?: { value: string; onChange: (value: string) => void };
  deferStudentValidation?: boolean;
  parseInput?: () => ReturnType<typeof contractInputFromFields>;
  suggestedStageId?: string | null | undefined;
  error?: string | undefined;
  completeLabel: string;
  onComplete: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onBack: () => void;
  onRestoreTerms?: () => void;
  onSaveWithout?: () => void;
  /** Part of the wizard this instance shows; the registration splits contract and material. */
  steps?: readonly SetupStep[];
  initialStep?: SetupStep | undefined;
  /** Keeps the side summary; the material step always uses the full width. */
  showSummary?: boolean;
  /** Enrollment plans each book receivable only: no "Só prever", fees or card terms. */
  planBooksOnly?: boolean;
  /** Called when validation points to a step outside `steps`. */
  onLeaveSteps?: (step: SetupStep) => void;
};

const introductions: Record<SetupStep, string> = {
  parties: copyPt.defineWhoPaysHowLongContractWorth,
  tuition: copyPt.combineValuesDatesCollectionEducation,
  material: copyPt.chooseTheBooksAndAgreeOnHowToPay,
  review: copyPt.checkOutTheDealBeforeYouFinish,
};

type SubmitContext = {
  props: Props;
  steps: readonly SetupStep[];
  fields: FormProps["fields"];
  material: SetupMaterial;
  step: SetupStep;
  index: number;
  go: (step: SetupStep) => void;
  panel: RefObject<HTMLDivElement | null>;
  setDueError: (value: string) => void;
};

function billingDueIsInvalid({
  props,
  fields,
  step,
}: Pick<SubmitContext, "props" | "fields" | "step">): boolean {
  if (!props.billingFirstDueDate || (step !== "parties" && step !== "review")) return false;
  const due = parseDateBR(props.billingFirstDueDate.value);
  const start = parseDateBR(fields.firstDueDate);
  return !due || Boolean(start && due < start);
}

function collectSetupErrors({
  props,
  fields,
  material,
  step,
}: Pick<SubmitContext, "props" | "fields" | "material" | "step">): ReturnType<
  typeof setupValidation
> {
  const { state, offer } = props;
  const all = setupValidation({
    fields,
    commandId: state.commandId.current,
    offer: offer.data,
    parsed:
      props.parseInput?.() ??
      contractInputFromFields(fields, state.commandId.current, props.renewedFromId),
  });
  if (!fields.materialBooks && fields.materialPayment !== "NONE") {
    if (material.installmentError) all.materialInstallments = material.installmentError;
    if (material.priceError) all.materialCustomPrice = material.priceError;
  }
  const scheduleError = booksScheduleIssue(fields.materialBooks, material.prices.data);
  if (scheduleError) all.materialBooks = scheduleError;
  if (props.deferStudentValidation) removeStudentErrors(all);
  return step === "review"
    ? all
    : Object.fromEntries(Object.entries(all).filter(([key]) => stepForField(key) === step));
}

function removeStudentErrors(errors: ReturnType<typeof setupValidation>): void {
  for (const key of Object.keys(errors))
    if (key.startsWith("student")) delete errors[key as keyof typeof errors];
}

function createSubmitHandler(context: SubmitContext): (event: FormEvent<HTMLFormElement>) => void {
  return (event) => {
    event.preventDefault();
    const { props, steps, fields, material, step, index, go, panel, setDueError } = context;
    if (props.pending || !props.offer.data) return;
    if (billingDueIsInvalid({ props, fields, step })) {
      setDueError(copyPt.pleaseReportValidDueDateFromStartContract);
      go("parties");
      focusPanel(panel.current, true);
      return;
    }
    setDueError("");
    const errors = collectSetupErrors({ props, fields, material, step });
    props.state.setErrors(errors);
    const invalidStep = firstInvalidStep(errors);
    if (invalidStep) {
      showInvalidStep(context, invalidStep);
      return;
    }
    const next = steps[index + 1];
    if (next) go(next);
    else void props.onComplete(event);
  };
}

/** A step outside this subset belongs to the host, which shows it instead. */
function showInvalidStep({ props, steps, go, panel }: SubmitContext, invalidStep: SetupStep): void {
  if (!steps.includes(invalidStep)) {
    props.onLeaveSteps?.(invalidStep);
    return;
  }
  go(invalidStep);
  focusPanel(panel.current, true);
}

function useSetupData(props: Props): {
  fields: FormProps["fields"];
  material: SetupMaterial;
  preview: FormProps["preview"];
  formProps: FormProps;
} {
  const { state, offer } = props;
  const fields = props.fields ?? state.fields;
  const material = useSetupMaterial({
    autoSuggest: !props.renewedFromId,
    fields,
    change: state.change,
    suggestedStageId: props.suggestedStageId,
  });
  const preview = setupTuitionPreview({
    fields,
    offer: offer.data,
    billingFirstDueDate: props.billingFirstDueDate
      ? (parseDateBR(props.billingFirstDueDate.value) ?? undefined)
      : undefined,
  });
  const formProps: FormProps = {
    fields,
    errors: state.errors,
    change: state.change,
    offer: offer.data,
    preview,
    onMonthlyAmountBlur: () => validatePrice(state, offer.data),
  };
  return { fields, material, preview, formProps };
}

export function ContractSetup(props: Props): ReactElement {
  const { fields, material, preview, formProps } = useSetupData(props);
  const steps = props.steps ?? setupSteps;
  const [step, setStep] = useState<SetupStep>(
    props.initialStep && steps.includes(props.initialStep)
      ? props.initialStep
      : (steps[0] ?? "parties"),
  );
  const [dueError, setDueError] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const index = steps.indexOf(step);
  useEffect(() => focusPanel(panel.current), [step]);
  const go = (next: SetupStep): void => {
    if (props.pending) return;
    setSummaryOpen(false);
    if (next === step) return;
    if (!steps.includes(next)) {
      props.onLeaveSteps?.(next);
      return;
    }
    setStep(next);
  };
  const submit = createSubmitHandler({
    props,
    steps,
    fields,
    material,
    step,
    index,
    go,
    panel,
    setDueError,
  });
  return (
    <SetupLayout
      {...{
        props,
        fields,
        material,
        preview,
        formProps,
        step,
        dueError,
        summaryOpen,
        panel,
        id,
        index,
        go,
        submit,
        steps,
      }}
      onToggleSummary={() => setSummaryOpen(!summaryOpen)}
      onClearDueError={() => setDueError("")}
    />
  );
}

type SetupLayoutProps = {
  props: Props;
  fields: FormProps["fields"];
  material: SetupMaterial;
  preview: FormProps["preview"];
  formProps: FormProps;
  step: SetupStep;
  dueError: string;
  summaryOpen: boolean;
  panel: RefObject<HTMLDivElement | null>;
  id: string;
  index: number;
  go: (step: SetupStep) => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  steps: readonly SetupStep[];
  onToggleSummary: () => void;
  onClearDueError: () => void;
};

function SetupLayout({
  props,
  fields,
  material,
  preview,
  formProps,
  step,
  dueError,
  summaryOpen,
  panel,
  id,
  index,
  go,
  submit,
  steps,
  onToggleSummary,
  onClearDueError,
}: SetupLayoutProps): ReactElement {
  // Plan-only book rows are narrow enough to keep the live summary beside the material.
  const summary =
    props.showSummary !== false && (step !== "material" || props.planBooksOnly === true);
  return (
    <div className={styles.root} ref={props.state.popup}>
      <form id={id} noValidate onSubmit={submit} className={styles.layout} data-summary={summary}>
        {summary && (
          <SetupAside
            id={id}
            fields={fields}
            preview={preview}
            material={material}
            step={step}
            pending={props.pending}
            onEdit={go}
            open={summaryOpen}
            onToggle={onToggleSummary}
            planOnly={props.planBooksOnly ?? false}
            offer={props.offer.data}
          />
        )}
        <SetupPanel
          panel={panel}
          step={step}
          index={index}
          count={steps.length}
          props={props}
          formProps={formProps}
          material={material}
          dueError={dueError}
          onClearDueError={onClearDueError}
          onEdit={go}
        />
      </form>
      <SetupFooter id={id} step={step} steps={steps} index={index} props={props} onEdit={go} />
    </div>
  );
}

type SetupNavigation = (step: SetupStep) => void;

function SetupAside({
  id,
  fields,
  preview,
  material,
  step,
  pending,
  onEdit,
  open,
  onToggle,
  planOnly,
  offer,
}: {
  planOnly: boolean;
  offer: FormProps["offer"];
  id: string;
  fields: FormProps["fields"];
  preview: FormProps["preview"];
  material: SetupMaterial;
  step: SetupStep;
  pending: boolean;
  onEdit: SetupNavigation;
  open: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <aside className={styles.summary} data-expanded={open}>
      <div className={styles.summaryHeading}>
        <h2>{copyPt.summaryOfTheContract}</h2>
      </div>
      <button
        type="button"
        className={styles.summaryToggle}
        aria-expanded={open}
        aria-controls={`${id}-summary`}
        onClick={onToggle}
      >
        {copyPt.summaryOfTheContract} <ChevronDown aria-hidden="true" />
      </button>
      <div id={`${id}-summary`} className={styles.summaryContents}>
        <SetupSummary
          fields={fields}
          preview={preview}
          material={material}
          step={step}
          onEdit={onEdit}
          pending={pending}
          planOnly={planOnly}
          offer={offer}
        />
      </div>
    </aside>
  );
}

type PanelProps = {
  panel: RefObject<HTMLDivElement | null>;
  step: SetupStep;
  index: number;
  count: number;
  props: Props;
  formProps: FormProps;
  material: SetupMaterial;
  dueError: string;
  onClearDueError: () => void;
  onEdit: SetupNavigation;
};

function SetupPanel({
  panel,
  step,
  index,
  count,
  props,
  formProps,
  material,
  dueError,
  onClearDueError,
  onEdit,
}: PanelProps): ReactElement {
  return (
    <div className={styles.panel} ref={panel}>
      <div key={step} className={styles.stepSlide}>
        <SetupHeader
          step={step}
          index={index}
          count={count}
          pending={props.pending}
          onRestoreTerms={props.onRestoreTerms}
          onClearDueError={onClearDueError}
        />
        <OfferFeedback offer={props.offer} />
        <fieldset disabled={props.pending} className={styles.step}>
          <SetupStepFields
            step={step}
            props={props}
            formProps={formProps}
            material={material}
            dueError={dueError}
            onEdit={onEdit}
          />
        </fieldset>
        {(props.error || props.state.submissionError) && (
          <ToastAlert variant="destructive">
            {props.error || props.state.submissionError}
          </ToastAlert>
        )}
      </div>
    </div>
  );
}

function SetupHeader({
  step,
  index,
  count,
  pending,
  onRestoreTerms,
  onClearDueError,
}: {
  step: SetupStep;
  index: number;
  count: number;
  pending: boolean;
  onRestoreTerms: Props["onRestoreTerms"];
  onClearDueError: () => void;
}): ReactElement {
  return (
    <header className={styles.panelHeading}>
      <div>
        <h2 tabIndex={-1}>{setupTitles[step]}</h2>
        <p>{introductions[step]}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
        {step === "parties" && onRestoreTerms && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => {
              onRestoreTerms();
              onClearDueError();
            }}
          >
            {copyPt.renewTerms}
          </Button>
        )}
        {count > 1 && (
          <span>
            {index + 1} {copyPt.of} {count}
          </span>
        )}
      </div>
    </header>
  );
}

function SetupStepFields({
  step,
  props,
  formProps,
  material,
  dueError,
  onEdit,
}: {
  step: SetupStep;
  props: Props;
  formProps: FormProps;
  material: SetupMaterial;
  dueError: string;
  onEdit: SetupNavigation;
}): ReactElement | null {
  if (step === "parties")
    return (
      <SetupParties
        {...formProps}
        studentKnown={props.studentKnown ?? false}
        billingFirstDueDate={props.billingFirstDueDate}
        dueError={dueError}
      />
    );
  if (step === "tuition")
    return <SetupTuition {...formProps} allowEnrollmentFee={props.allowEnrollmentFee ?? false} />;
  if (step === "material")
    return (
      <SetupMaterialStep
        formProps={formProps}
        material={material}
        billingDueDate={props.billingFirstDueDate?.value}
        missingStage={Boolean(props.steps && !props.suggestedStageId)}
        planOnly={props.planBooksOnly ?? false}
      />
    );
  if (step === "review")
    return (
      <SetupReview
        {...formProps}
        material={material}
        onEdit={onEdit}
        billingFirstDueDate={props.billingFirstDueDate?.value}
      />
    );
  return null;
}

function SetupMaterialStep({
  formProps,
  material,
  billingDueDate,
  missingStage,
  planOnly,
}: {
  missingStage: boolean;
  planOnly: boolean;
  formProps: FormProps;
  material: SetupMaterial;
  billingDueDate: string | undefined;
}): ReactElement {
  const months = durationFromDates(formProps.fields);
  if (months < 1 || months > MAX_CONTRACT_MONTHS)
    return <p>{copyPt.setDurationContractSelectBooks}</p>;
  return (
    <>
      {missingStage && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.stageNotSetChooseBookManually}
        </p>
      )}
      <SemesterBooks
        {...formProps}
        material={material}
        billingDueDate={billingDueDate}
        planOnly={planOnly}
      />
    </>
  );
}

function nextButtonLabel(next: SetupStep | undefined, completeLabel: string): string {
  if (!next) return completeLabel;
  if (next === "review") return copyPt.checkContract;
  if (next === "material") return copyPt.goToMaterials;
  return copyPt.continue;
}

function SetupFooter({
  id,
  step,
  steps,
  index,
  props,
  onEdit,
}: {
  id: string;
  step: SetupStep;
  steps: readonly SetupStep[];
  index: number;
  props: Props;
  onEdit: SetupNavigation;
}): ReactElement {
  const back = (): void => {
    if (index === 0) props.onBack();
    else onEdit(steps[index - 1] ?? "parties");
  };
  return (
    <div className={styles.footer}>
      {props.onSaveWithout && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={props.pending}
          onClick={props.onSaveWithout}
        >
          {copyPt.saveUncontracted}
        </Button>
      )}
      <div className={styles.footerActions}>
        <Button
          type="button"
          size="compact-responsive"
          variant="ghost"
          disabled={props.pending}
          onClick={back}
        >
          <ArrowLeft aria-hidden="true" /> {copyPt.back2}
        </Button>
        <Button
          form={id}
          type="submit"
          size="compact-responsive"
          loading={props.pending}
          disabled={props.pending || !props.offer.data}
        >
          {step === "review" ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
          {nextButtonLabel(steps[index + 1], props.completeLabel)}
        </Button>
      </div>
    </div>
  );
}

function OfferFeedback({ offer }: { offer: ContractOperation["offer"] }): ReactElement | null {
  if (offer.isPending)
    return (
      <p role="status" className={styles.help}>
        {copyPt.loadingConditions}
      </p>
    );
  if (offer.isError)
    return (
      <ToastAlert variant="destructive">
        {copyPt.couldNotLoadConditions}{" "}
        <Button type="button" variant="link" onClick={() => void offer.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!offer.data)
    return (
      <ToastAlert variant="warning" toastTimeout={0}>
        {copyPt.setFinancialConditionsInSettingsToCreateTheContract}
      </ToastAlert>
    );
  return null;
}
