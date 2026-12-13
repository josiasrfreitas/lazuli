import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { RouterInputs } from "@lazuli/api";
import type { RegistrationDocumentKind } from "@lazuli/domain";
import { studentIntakeEnrollSchema, studentIntakeResumeSchema } from "@lazuli/validators";
import {
  contractInputFromFields,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import type { LeadRegistration } from "~/features/admissions/lead-capture-dialog";
import { studentContractInput, toContactUpdate, toCreateInput } from "./finance-model";
import type { NewStudentFields } from "./reducer";

export function intakeSaveIssue({
  blockedLead,
  entryPeriod,
  selectedId,
  optionsFetching,
  selected,
  stageId,
  waitingPlacement,
}: {
  blockedLead: boolean;
  entryPeriod: "CURRENT" | "NEXT";
  selectedId: string;
  optionsFetching: boolean;
  selected: boolean;
  stageId: string | null;
  waitingPlacement: boolean;
}): string | undefined {
  if (blockedLead) return copyPt.checkOutLeadLinkBeforeYouSaveStudent;
  if (waitingPlacement) return copyPt.completeLeadPlacementTestBeforeCreatingTheStudent;
  if (selectedId && (optionsFetching || !selected))
    return copyPt.checkOutClassAcademicStageBeforeSaving;
  if (entryPeriod === "CURRENT" && selected && !stageId)
    return copyPt.finishThePlacementTestBeforeYouConfirmTheClass;
  return undefined;
}

export function intakeContract({
  withContract,
  existingContract,
  existingStudentId,
  fields,
  student,
  commandId,
}: {
  withContract: boolean;
  existingContract: boolean;
  existingStudentId: string | undefined;
  fields: ContractFields;
  student: NewStudentFields;
  commandId: string;
}): ReturnType<typeof contractInputFromFields> | null {
  if (!withContract || existingContract) return null;
  if (existingStudentId)
    return contractInputFromFields(
      { ...fields, studentMode: "existing", studentId: existingStudentId },
      commandId,
    );
  return studentContractInput({ fields, student, commandId });
}

export type IntakePendingItem = {
  kind: "class" | "contract" | "documents";
  label: string;
};

const DOCUMENT_LABELS: Record<RegistrationDocumentKind, string> = {
  student: copyPt.studentIdentity2,
  guardian: copyPt.identityOfTheGuardian2,
  residence: copyPt.proofOfResidence2,
  photo: copyPt.studentPhoto2,
};

export function intakePendingItems({
  selected,
  entryPeriod,
  existingEnrollment,
  waitingPlacement,
  withContract,
  existingContract,
  missingDocuments,
}: {
  selected: boolean;
  entryPeriod: "CURRENT" | "NEXT";
  existingEnrollment: boolean;
  waitingPlacement: boolean;
  withContract: boolean;
  existingContract: boolean;
  missingDocuments: RegistrationDocumentKind[] | null;
}): IntakePendingItem[] {
  const items: IntakePendingItem[] = [];
  if (!selected && !existingEnrollment)
    items.push({
      kind: "class",
      label: pendingClassLabel(entryPeriod, waitingPlacement),
    });
  if (!withContract && !existingContract)
    items.push({
      kind: "contract",
      label: copyPt.finishContractContractDataDraftWillNotSaved,
    });
  if (missingDocuments === null || missingDocuments.length > 0)
    items.push({
      kind: "documents",
      label: missingDocuments
        ? formatMessage(
            copyPt.formatAttach,
            missingDocuments.map((kind) => DOCUMENT_LABELS[kind]).join(", "),
          )
        : copyPt.checkTheRegistrationAttachments,
    });
  return items;
}

function pendingClassLabel(entryPeriod: "CURRENT" | "NEXT", waitingPlacement: boolean): string {
  if (entryPeriod === "NEXT") return copyPt.chooseAFitInNextSemestersClassFormation;
  return waitingPlacement
    ? copyPt.finishThePlacementTestAndChooseTheClass
    : copyPt.setTheClassOnTheStudentPage;
}

type IntakeCommand =
  | RouterInputs["students"]["enrollNew"]
  | RouterInputs["students"]["resumeIntake"];
type IntakeShared = {
  entryPeriod: "CURRENT" | "NEXT";
  stageId: string | null;
  classId: string | null;
  planId: string | null;
  contract: RouterInputs["students"]["enrollNew"]["contract"];
  allowPending: boolean;
};
type IntakeParse = { input: IntakeCommand; error?: never } | { input?: never; error: string };

export function parseIntakeCommand({
  existingStudentId,
  fields,
  hasGuardian,
  commandId,
  candidateId,
  draftLead,
  shared,
}: {
  existingStudentId: string | undefined;
  fields: NewStudentFields;
  hasGuardian: boolean;
  commandId: string;
  candidateId: string | null;
  draftLead: LeadRegistration | null;
  shared: IntakeShared;
}): IntakeParse {
  if (existingStudentId) {
    const parsed = studentIntakeResumeSchema.safeParse({
      studentId: existingStudentId,
      contact: toContactUpdate(fields, hasGuardian),
      ...shared,
    });
    return parsed.success
      ? { input: parsed.data }
      : { error: parsed.error.issues[0]?.message ?? copyPt.checkTheStudentsData };
  }
  const parsed = studentIntakeEnrollSchema.safeParse({
    commandId,
    candidateId,
    leadRegistration: draftLead,
    student: toCreateInput(fields),
    ...shared,
  });
  return parsed.success
    ? { input: parsed.data }
    : { error: parsed.error.issues[0]?.message ?? copyPt.checkTheStudentsData };
}
