"use client";

import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogDescription,
  DialogPortal,
  DialogTitle,
  ToastAlert,
} from "@lazuli/ui";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import { Actions } from "./actions";
import { AddressSection } from "./address-section";
import { ClassSection } from "./class-section";
import { useContractDraft, type ContractDraft } from "./contract-draft";
import { ContractScreen } from "./contract-screen";
import { DocumentStage } from "./document-stage";
import { Documents, type PhoneTarget } from "./documents";
import { EnrollmentLoading } from "./enrollment-loading";
import styles from "./enrollment-modal.module.css";
import { EnrollmentSurface } from "./enrollment-surface";
import form from "./form.module.css";
import { EnrollmentLeadCapture, EnrollmentQuestions } from "./overlays";
import { GuardianSection, StudentSection } from "./person-sections";
import { Review } from "./review";
import scale from "./scale.module.css";
import { isLastStep, stepsOf } from "./steps";
import { Total } from "./summary";
import { Trail } from "./trail";

export function EnrollmentDialogView({ model }: { model: EnrollmentModel }): ReactElement {
  const { existingStudentId, existing, existingPending } = model;
  if (existingStudentId && (!existing.data || !existingPending.data))
    return (
      <EnrollmentLoading
        error={existing.error?.message ?? existingPending.error?.message}
        onClose={() => model.onOpenChange(false)}
        onRetry={() => {
          void existing.refetch();
          void existingPending.refetch();
        }}
      />
    );
  return <EnrollmentModal model={model} />;
}

/** The contract draft lives above the steps and above the placement test, so neither resets it. */
function EnrollmentModal({ model }: { model: EnrollmentModel }): ReactElement {
  const draft = useContractDraft(model);
  const [phone, setPhone] = useState<PhoneTarget>(null);
  const { documents } = model;
  if (model.capturingLead) return <EnrollmentLeadCapture model={model} />;
  return (
    <>
      <Dialog
        onOpenChange={(open, { reason }) => {
          if (open) return;
          // Esc leaves one thing at a time: first the file, then the phone code, then the modal.
          if (reason === "escape-key" && documents.selection) {
            if (!documents.captureBusy) documents.setSelection(null);
          } else if (reason === "escape-key" && phone) setPhone(null);
          else model.close();
        }}
        open
      >
        <DialogPortal>
          <DialogBackdrop />
          <EnrollmentSurface
            data-discard-scope={model.discardScope}
            data-step={model.step}
            initialFocus={() =>
              model.popup.current?.querySelector<HTMLInputElement>('input[name="fullName"]') ?? true
            }
            ref={model.popup}
            showCloseButton={false}
          >
            <Frame draft={draft} model={model} onPhone={setPhone} phone={phone} />
          </EnrollmentSurface>
        </DialogPortal>
      </Dialog>
      <EnrollmentQuestions model={model} />
    </>
  );
}

type FrameProps = {
  model: EnrollmentModel;
  draft: ContractDraft;
  phone: PhoneTarget;
  onPhone: (target: PhoneTarget) => void;
};

/** One large modal: the rail holds progress, results, papers and total; the rest is form. */
function Frame({ model, draft, phone, onPhone }: FrameProps): ReactElement {
  const { step, documents, existingStudentId } = model;
  const { go, back } = useSteps(model);
  const papers = <Documents model={model} onPhone={onPhone} phone={phone} />;
  const priced = (step === "contract" || step === "review") && !model.existingContract;
  return (
    <div className={`${styles.frame} ${scale.scale}`}>
      <aside className={styles.rail}>
        <DialogTitle>{existingStudentId ? copyPt.continueRegister : copyPt.newStudent}</DialogTitle>
        <DialogDescription className="sr-only">
          {existingStudentId
            ? copyPt.checkTheStudentDataAndContinueThePendingSteps
            : copyPt.searchLeadOrFillStudentsData}
        </DialogDescription>
        <Trail draft={draft} go={go} model={model} />
        <div className={styles.papers}>{papers}</div>
        {priced ? (
          <div className={`${styles.money} ${motion.enter}`}>
            <Total draft={draft} model={model} />
          </div>
        ) : null}
      </aside>
      <div className={styles.stage}>
        <StepForm back={back} draft={draft} model={model} onPhone={onPhone} phone={phone} />
        <footer className={styles.footer}>
          <div className={styles.canvas}>
            {model.error && !model.confirmation ? (
              <ToastAlert variant="destructive">{model.error}</ToastAlert>
            ) : null}
            <Actions go={go} model={model} />
          </div>
        </footer>
        {documents.selection ? (
          <DocumentStage documents={documents} selection={documents.selection} />
        ) : null}
      </div>
      <div className={styles.close}>
        <Button
          aria-label={copyPt.close}
          onClick={model.close}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

/** Moves between steps, says which way it went and puts the focus where the writing starts. */
function useSteps(model: EnrollmentModel): { go: (step: IntakeStep) => void; back: boolean } {
  const { step, popup } = model;
  const position = stepsOf(model).findIndex(({ id }) => id === step);
  const last = useRef({ position, back: false });
  if (last.current.position !== position)
    last.current = { position, back: position < last.current.position };
  const opened = useRef(step);
  useEffect(() => {
    if (opened.current === step) return;
    opened.current = step;
    // A button that jumps to a field has already placed the focus.
    if (popup.current?.querySelector("form")?.contains(document.activeElement)) return;
    firstField(popup.current)?.focus({ preventScroll: true });
  }, [step, popup]);
  return {
    back: last.current.back,
    go: (next) => {
      if (model.pending || (next === "contract" && model.existingContract)) return;
      model.setStep(next);
      model.setError("");
      if (next === "contract" || next === "review") model.setVisitedContract(true);
    },
  };
}

function firstField(root: HTMLElement | null): HTMLElement | null {
  const inputs = root?.querySelectorAll<HTMLElement>(
    "form input:not([aria-hidden='true'], [tabindex='-1'])",
  );
  return (
    // A folded group keeps its fields on the page, out of sight and out of reach.
    [...(inputs ?? [])].find((input) => input.checkVisibility({ visibilityProperty: true })) ??
    root?.querySelector<HTMLElement>("[data-primary]:not(:disabled)") ??
    null
  );
}

function StepForm({
  model,
  draft,
  phone,
  onPhone,
  back,
}: FrameProps & { back: boolean }): ReactElement {
  const { step, popup } = model;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (isLastStep(model)) model.requestSave(!model.existingContract);
    else if (step === "contract" && !draft.attempt())
      requestAnimationFrame(() =>
        popup.current?.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus(),
      );
    else model.advance(event);
  };
  return (
    <form
      className={`${styles.main} scrollbar-subtle`}
      id="intake-enroll"
      key={step}
      noValidate
      onSubmit={submit}
    >
      <fieldset
        className={`${form.canvas} ${motion.step} ${styles.canvas}`}
        data-back={back}
        data-screen={step}
        disabled={model.pending}
      >
        {step === "student" ? (
          <>
            <StudentSection model={model} />
            <GuardianSection model={model} />
            <AddressSection model={model} />
            <div className={styles.phoneDocuments}>
              <Documents model={model} onPhone={onPhone} phone={phone} />
            </div>
          </>
        ) : null}
        {step === "pedagogy" ? <ClassSection model={model} /> : null}
        {step === "contract" ? <ContractScreen draft={draft} model={model} /> : null}
        {step === "review" ? <Review draft={draft} model={model} /> : null}
      </fieldset>
    </form>
  );
}
