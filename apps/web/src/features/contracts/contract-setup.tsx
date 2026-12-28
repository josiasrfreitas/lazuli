"use client";
import copyPt from "../../i18n/pt";
import { SemesterBooks, usePricedBooks } from "./semester-books";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { ChevronDown } from "lucide-react";
import { ToastAlert } from "@lazuli/ui";
import { parseDateBR } from "~/lib/masks";
import type { FormProps } from "./contract-form-fields";
import {
  contractInputFromFields,
  durationFromDates,
  MAX_CONTRACT_MONTHS,
} from "./contract-form-model";
import type { ContractFormState, OfferQuery } from "./new-contract-state";
import { validatePrice } from "./new-contract-state";
import {
  firstInvalidStep,
  setupSteps,
  setupTitles,
  setupTuitionPreview,
  setupValidation,
  stepForField,
  type SetupStep,
} from "./contract-setup-model";
import { useSetupMaterial, type SetupMaterial } from "./contract-setup-material";
import { SetupParties, SetupReview, SetupTuition } from "./contract-setup-sections";
import { OfferFeedback } from "./contract-setup-offer-feedback";
import { SetupSummary } from "./contract-setup-summary";
import { SetupFooter } from "./contract-setup-footer";
import type { ClassStep } from "./contract-setup-model";
import { booksScheduleIssue } from "./book-schedule-model";
import styles from "./contract-setup.module.css";
import { focusPanel } from "./contract-setup-focus";

type Props = {
  state: ContractFormState;
  fields?: FormProps["fields"];
  offer: OfferQuery;
  pending: boolean;
  studentKnown?: boolean;
  renewedFromId?: string;
  allowEnrollmentFee?: boolean;
  /** Shown under the review, such as values that need a confirmation. */
  reviewNotice?: ReactNode;
  billingFirstDueDate?: { value: string; onChange: (value: string) => void };
  deferStudentValidation?: boolean;
  parseInput?: () => ReturnType<typeof contractInputFromFields>;
  suggestedStageId?: string | null | undefined;
  error?: string | undefined;
  completeLabel: string;
  onComplete: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onBack: () => void;
  onSaveWithout?: () => void;
  /** Part of the wizard this instance shows; the registration splits contract and material. */
  steps?: readonly SetupStep[];
  initialStep?: SetupStep | undefined;
  /** The next class, decided first in the same conversation. */
  classStep?: ClassStep;
  /** Keeps the side summary. */
  showSummary?: boolean;
  /** Called when validation points to a step outside `steps`. */
  onLeaveSteps?: (step: SetupStep) => void;
};

const introductions: Record<SetupStep, string> = {
  class: copyPt.continuityClassIntroduction,
  parties: copyPt.defineWhoPaysHowLongContractWorth,
  tuition: copyPt.combineValuesDatesCollectionEducation,
  material: copyPt.chooseTheBooksAndReviewEachCharge,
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

function billingDueIsInvalid({ props, step }: Pick<SubmitContext, "props" | "step">): boolean {
  if (props.steps && !props.steps.includes("parties")) return false;
  if (!props.billingFirstDueDate || (step !== "parties" && step !== "review")) return false;
  return !parseDateBR(props.billingFirstDueDate.value);
}

function parsedSetup(
  { billingFirstDueDate: due, renewedFromId, state }: SubmitContext["props"],
  fields: SubmitContext["fields"],
): ReturnType<typeof contractInputFromFields> {
  return contractInputFromFields(
    due ? { ...fields, billingFirstDueDate: due.value } : fields,
    state.commandId.current,
    renewedFromId,
  );
}

function materialErrors(
  fields: SubmitContext["fields"],
  material: SetupMaterial,
): ReturnType<typeof setupValidation> {
  const errors: ReturnType<typeof setupValidation> = {};
  if (!fields.materialBooks && fields.materialPayment !== "NONE") {
    if (material.installmentError) errors.materialInstallments = material.installmentError;
    if (material.priceError) errors.materialCustomPrice = material.priceError;
  }
  const scheduleError = booksScheduleIssue(fields.materialBooks, material.prices.data);
  if (scheduleError) errors.materialBooks = scheduleError;
  return errors;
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
    parsed: props.parseInput?.() ?? parsedSetup(props, fields),
  });
  Object.assign(all, materialErrors(fields, material));
  if (props.deferStudentValidation) removeStudentErrors(all);
  if (props.classStep) removeErrorsOutside(all, props.steps ?? setupSteps);
  return step === "review"
    ? all
    : Object.fromEntries(Object.entries(all).filter(([key]) => stepForField(key) === step));
}

/** Terms that are not being renewed have nothing to correct. */
function removeErrorsOutside(
  errors: ReturnType<typeof setupValidation>,
  steps: readonly SetupStep[],
): void {
  for (const key of Object.keys(errors))
    if (!steps.includes(stepForField(key))) delete errors[key as keyof typeof errors];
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
    const showProblem = (at: SetupStep): void => {
      go(at);
      focusPanel(panel.current, true);
    };
    if ((step === "class" || step === "review") && props.classStep?.refuse()) {
      showProblem("class");
      return;
    }
    if (billingDueIsInvalid({ props, step })) {
      setDueError(copyPt.enterAValidFirstDueDate);
      showProblem("parties");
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
  usePricedBooks({
    enabled: Boolean(props.classStep),
    fields,
    change: state.change,
    material,
    contractId: props.renewedFromId,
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
    onMonthlyAmountBlur: () => validatePrice(state),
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
}: SetupLayoutProps): ReactElement {
  // The registration keeps its live totals beside the books; elsewhere they take the full width.
  const registration = Boolean(props.steps);
  const summary = props.showSummary !== false && (step !== "material" || registration);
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
            totals={registration}
            offer={props.offer.data}
            steps={steps}
            classStep={props.classStep}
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
  totals,
  offer,
  steps,
  classStep,
}: {
  steps: readonly SetupStep[];
  classStep: ClassStep | undefined;
  totals: boolean;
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
  const title = classStep ? copyPt.continuitySummary : copyPt.summaryOfTheContract;
  return (
    <aside className={styles.summary} data-expanded={open}>
      <div className={styles.summaryHeading}>
        <h2>{title}</h2>
      </div>
      <button
        type="button"
        className={styles.summaryToggle}
        aria-expanded={open}
        aria-controls={`${id}-summary`}
        onClick={onToggle}
      >
        {title} <ChevronDown aria-hidden="true" />
      </button>
      <div id={`${id}-summary`} className={styles.summaryContents}>
        <SetupSummary
          fields={fields}
          preview={preview}
          material={material}
          step={step}
          onEdit={onEdit}
          pending={pending}
          totals={totals}
          offer={offer}
          steps={steps}
          classStep={classStep}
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
  onEdit,
}: PanelProps): ReactElement {
  return (
    <div className={styles.panel} ref={panel}>
      <div key={step} className={styles.stepSlide}>
        <SetupHeader step={step} index={index} count={count} wider={Boolean(props.classStep)} />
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
  wider,
}: {
  step: SetupStep;
  index: number;
  count: number;
  /** The review covers the class too, not only the contract. */
  wider: boolean;
}): ReactElement {
  return (
    <header className={styles.panelHeading}>
      <div>
        <h2 tabIndex={-1}>{wider && step === "review" ? copyPt.check : setupTitles[step]}</h2>
        <p>{introductions[step]}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
        {count > 1 && (
          <span>
            {index + 1} {copyPt.of} {count}
          </span>
        )}
      </div>
    </header>
  );
}

/** A registration that knows no stage leaves the book to be chosen by hand. */
const isStageMissing = ({ steps, suggestedStageId, classStep }: Props): boolean =>
  Boolean(steps && !suggestedStageId && !classStep);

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
  if (step === "class") return <>{props.classStep?.content}</>;
  if (step === "parties")
    return (
      <SetupParties
        {...formProps}
        studentKnown={Boolean(props.studentKnown)}
        billingFirstDueDate={props.billingFirstDueDate}
        dueError={dueError}
      />
    );
  if (step === "tuition")
    return <SetupTuition {...formProps} allowEnrollmentFee={Boolean(props.allowEnrollmentFee)} />;
  if (step === "material")
    return (
      <SetupMaterialStep
        formProps={formProps}
        material={material}
        billingDueDate={props.billingFirstDueDate?.value}
        missingStage={isStageMissing(props)}
        renewedFromId={props.renewedFromId}
      />
    );
  if (step === "review")
    return (
      <SetupReview
        {...formProps}
        material={material}
        onEdit={onEdit}
        notice={props.reviewNotice}
        steps={props.steps}
        classStep={props.classStep}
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
  renewedFromId,
}: {
  missingStage: boolean;
  renewedFromId: string | undefined;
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
        contractId={renewedFromId}
        planOnly
      />
    </>
  );
}
