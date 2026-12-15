"use client";

import type { ReactElement } from "react";

import { LeadCaptureDialog } from "~/features/admissions/lead-capture-dialog";
import { DiscardRegistrationDialog } from "~/features/shared/discard-registration-dialog";
import { PendingRegistrationDialog } from "~/features/shared/pending-registration-dialog";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel, IntakeStep } from "../new-student-dialog";
import type { IntakePendingItem } from "../new-student-save";

/** The placement test replaces the registration while it is filled in; it is never on top of it. */
export function EnrollmentLeadCapture({ model }: { model: EnrollmentModel }): ReactElement {
  const { state, minor, draftLead } = model;
  const { fields } = state;
  return (
    <LeadCaptureDialog
      destination={{
        initial: draftLead,
        identity: {
          fullName: fields.fullName,
          birthDate: fields.birthDate,
          phone: minor ? fields.guardianPhone : fields.phone,
          email: minor ? fields.guardianEmail : fields.email,
          contactName: minor ? fields.guardianName : "",
          contactRole: minor ? "GUARDIAN" : "STUDENT",
          contactOwner: minor ? "GUARDIAN" : "STUDENT",
        },
        onConfirm: (registration) => {
          model.setDraftLead(registration);
          model.setDirty(true);
          model.setStageId(
            registration.lead.englishExperience === "SOME" ? null : registration.lead.stageId,
          );
          model.setSelectedId("");
          model.setError("");
        },
      }}
      initialEnglishExperience="SOME"
      initialName={fields.fullName}
      onClose={() => model.setCapturingLead(false)}
    />
  );
}

const FIELD_LABELS: Record<string, string> = {
  fullName: copyPt.studentName,
  birthDate: copyPt.dateOfBirth3,
  cpf: copyPt.studentsCpfOrRg,
  rg: "RG do aluno",
  phone: copyPt.studentsPhoneOrEmail,
  guardianName: copyPt.guardiansName,
  guardianBirthDate: copyPt.guardiansDateOfBirth,
  guardianCpf: copyPt.guardiansCpfOrRg,
  guardianRg: copyPt.guardiansRg,
  guardianPhone: copyPt.telephoneOrEMailFromTheGuardian,
};

function blockingLabel(item: { field?: string | undefined; label: string }): string {
  if (item.field === "birthDate" && item.label.includes("inválida"))
    return copyPt.birthCheckOutTheDate;
  return (item.field && FIELD_LABELS[item.field]) || item.label;
}

function pendingLabel(item: IntakePendingItem, model: EnrollmentModel): string {
  if (item.kind === "documents") return item.label;
  if (item.kind === "contract") return copyPt.contractDraftWillNotBeSaved;
  if (item.label.startsWith("Concluir o nivelamento")) return copyPt.placementTestAndClass;
  return model.entryPeriod === "NEXT" ? copyPt.classOfTheNextSemester : copyPt.classOfThisSemester;
}

const PENDING_STEP: Record<IntakePendingItem["kind"], IntakeStep> = {
  documents: "student",
  class: "pedagogy",
  contract: "contract",
};

function EnrollmentConfirmation({ model }: { model: EnrollmentModel }): ReactElement | null {
  const { confirmation } = model;
  if (!confirmation) return null;
  const leave = (): void => model.setConfirmation(null);
  return (
    <PendingRegistrationDialog
      blockingItems={confirmation.blocking.map((item) => ({
        label: blockingLabel(item),
        onResolve: () => {
          leave();
          model.setStep(item.step);
          if (item.step === "contract") model.setVisitedContract(true);
          if (item.step === "student") model.validateStudent();
          if (item.field)
            requestAnimationFrame(() =>
              model.popup.current?.querySelector<HTMLElement>(`[name="${item.field}"]`)?.focus(),
            );
        },
      }))}
      entity="aluno"
      error={model.error || undefined}
      onBack={() => {
        leave();
        model.setError("");
      }}
      onConfirm={() => {
        if (confirmation.input) void model.persist(confirmation.input);
      }}
      onDiscard={() => model.onOpenChange(false)}
      onReviewPending={(index) => {
        const kind = confirmation.items[index]?.kind;
        const step = kind ? PENDING_STEP[kind] : "contract";
        leave();
        model.setError("");
        model.setStep(step);
        if (step === "contract") model.setVisitedContract(true);
      }}
      pending={model.pending}
      pendingItems={confirmation.items.map((item) => pendingLabel(item, model))}
    />
  );
}

/** Both questions rise inside the open modal, over its footer. */
export function EnrollmentQuestions({ model }: { model: EnrollmentModel }): ReactElement {
  return (
    <>
      <EnrollmentConfirmation model={model} />
      {model.discarding ? (
        <DiscardRegistrationDialog
          onDiscard={() => model.onOpenChange(false)}
          onKeep={() => model.setDiscarding(false)}
          // `close` already found work to lose, which may be a file or a lead instead of text.
          significant
        />
      ) : null}
    </>
  );
}
