import { registrationDocuments } from "../registration-documents";
import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { dateLabel } from "~/features/admissions/labels";
import { initialNewStudentState, type NewStudentFields } from "./reducer";

type ExistingStudent = NonNullable<RouterOutputs["students"]["byId"]>;
type PendingActions = NonNullable<RouterOutputs["students"]["pendingActions"]>;
type Lead = NonNullable<RouterOutputs["admissions"]["byId"]>;

export function existingStudentFields(student: ExistingStudent): NewStudentFields {
  const { contact, guardian } = student;
  return {
    fullName: contact.fullName,
    phone: contact.phone ?? "",
    email: contact.email ?? "",
    ...registrationDocuments(contact),
    birthDate: formatDateOnlyBR(contact.birthDate ?? undefined),
    ...existingGuardianFields(guardian),
  };
}

function existingGuardianFields(
  guardian: ExistingStudent["guardian"],
): Pick<
  NewStudentFields,
  | "guardianName"
  | "guardianPhone"
  | "guardianEmail"
  | "guardianCpf"
  | "guardianRg"
  | "guardianBirthDate"
> {
  const { cpf, rg } = registrationDocuments(guardian);
  return {
    guardianCpf: cpf,
    guardianRg: rg,
    guardianBirthDate: formatDateOnlyBR(guardian?.birthDate ?? undefined),
    guardianName: guardian?.fullName ?? "",
    guardianPhone: guardian?.phone ?? "",
    guardianEmail: guardian?.email ?? "",
  };
}

export function existingStudentSelections(pending: PendingActions): {
  candidateId: string | null;
  stageId: string | null;
  format: "IN_PERSON" | "ONLINE";
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
  entryPeriod: "CURRENT" | "NEXT";
  selectedId: string;
} {
  const linked = pending.lead;
  const future = pending.enrollment ? null : pending.futurePlacement;
  return {
    candidateId: linked?.id ?? null,
    stageId: selectedStageId(pending, future),
    ...selectionClassFormat(pending, future),
    entryPeriod: future || pending.undatedIntake ? "NEXT" : "CURRENT",
    selectedId: future?.planId ?? "",
  };
}

type Selection = Pick<
  ReturnType<typeof existingStudentSelections>,
  "entryPeriod" | "selectedId" | "stageId"
>;

/**
 * The contract starts on the day the student does. That is the saved day while the destination is the
 * saved one, or the first day of the class chosen for the next period. Without a day ahead, today.
 */
export function suggestedContractStart(
  chosen: Selection,
  {
    pending,
    periodStart,
    classStart,
    today,
  }: {
    pending: PendingActions | undefined;
    periodStart: string | undefined;
    classStart: string | undefined;
    today: string;
  },
): string | undefined {
  const entryOn = pending?.firstEntryOn;
  if (entryOn && entryOn > today && keepsSavedDestination(chosen, pending)) return entryOn;
  if (chosen.entryPeriod !== "NEXT" || !periodStart) return undefined;
  return classStart && classStart > periodStart ? classStart : periodStart;
}

function keepsSavedDestination(chosen: Selection, pending: PendingActions): boolean {
  const saved = existingStudentSelections(pending);
  return (
    saved.entryPeriod === chosen.entryPeriod &&
    saved.selectedId === chosen.selectedId &&
    saved.stageId === chosen.stageId
  );
}

function selectedStageId(
  pending: PendingActions,
  future: PendingActions["futurePlacement"] | null,
): string | null {
  const candidates = [
    future?.stageId,
    pending.undatedIntake?.stageId,
    pending.lead?.stageId,
    pending.enrollment?.class?.sharedStage?.id,
  ];
  return candidates.find((stageId) => typeof stageId === "string") ?? null;
}

function selectionClassFormat(
  pending: PendingActions,
  future: PendingActions["futurePlacement"] | null,
): Pick<ReturnType<typeof existingStudentSelections>, "format" | "scheduleType"> {
  const current = existingClassFormat(pending);
  return {
    format: future?.plan?.format ?? current.format,
    scheduleType: future?.plan?.scheduleType ?? current.scheduleType,
  };
}

function existingClassFormat(
  pending: PendingActions,
): Pick<ReturnType<typeof existingStudentSelections>, "format" | "scheduleType"> {
  const linked = pending.lead;
  const enrollmentClass = pending.enrollment?.class;
  return {
    format: enrollmentClass?.format ?? linked?.format ?? "IN_PERSON",
    scheduleType: enrollmentClass?.scheduleType ?? linked?.scheduleType ?? "PERSONALIZED",
  };
}

function leadContactFields(
  lead: Lead,
): Pick<NewStudentFields, "phone" | "email" | "guardianName" | "guardianPhone" | "guardianEmail"> {
  const guardianContact = lead.contactOwner === "GUARDIAN";
  return {
    phone: guardianContact ? "" : (lead.phone ?? ""),
    email: guardianContact ? "" : (lead.email ?? ""),
    ...leadGuardianFields(lead),
  };
}

function leadGuardianFields(
  lead: Lead,
): Pick<NewStudentFields, "guardianName" | "guardianPhone" | "guardianEmail"> {
  const guardianContact = lead.contactOwner === "GUARDIAN";
  return {
    guardianName:
      lead.contactRole === "GUARDIAN" || guardianContact ? (lead.contactName ?? "") : "",
    guardianPhone: guardianContact ? (lead.phone ?? "") : "",
    guardianEmail: guardianContact ? (lead.email ?? "") : "",
  };
}

export function leadStudentFields(lead: Lead): NewStudentFields {
  return {
    ...initialNewStudentState.fields,
    fullName: lead.fullName,
    birthDate: lead.birthDate ? dateLabel(lead.birthDate) : "",
    ...leadContactFields(lead),
  };
}

export function leadStudentSelections(lead: Lead): {
  stageId: string | null;
  format: "IN_PERSON" | "ONLINE";
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
  entryPeriod: "CURRENT" | "NEXT";
  selectedId: string;
} {
  const futurePlan = Boolean(
    lead.allocationPlan &&
    lead.allocationPlan.semester.startDate > new Date(toDateOnlySaoPaulo(new Date())),
  );
  return {
    stageId: lead.stageId,
    format: lead.format ?? "IN_PERSON",
    scheduleType: lead.scheduleType ?? "PERSONALIZED",
    entryPeriod: futurePlan ? "NEXT" : "CURRENT",
    selectedId: futurePlan ? (lead.allocationPlan?.id ?? "") : (lead.allocationPlan?.classId ?? ""),
  };
}
