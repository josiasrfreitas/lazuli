import { STUDENT_STATUS_LABELS } from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { formatDateOnlyBR } from "~/lib/format";

export type RegisteredStudent = RouterOutputs["semesterOrganization"]["students"]["rows"][number];

export const bornOn = (birthDate: string | null | undefined): string | null =>
  birthDate ? formatMessage(copyPt.formatBornOn, formatDateOnlyBR(birthDate)) : null;

const currentClasses = ({ current, entered }: RegisteredStudent): string => {
  const known = new Set(current.map(({ className }) => className));
  return (
    [
      ...current.map(({ className, stageCode, scheduleType }) =>
        scheduleType === "PERSONALIZED" ? `${className} · ${stageCode}` : className,
      ),
      ...entered
        .filter(({ className }) => !known.has(className))
        .map(({ className, entryDate }) =>
          formatMessage(copyPt.formatClassFrom, className, formatDateOnlyBR(entryDate)),
        ),
    ].join(" / ") || copyPt.noCurrentClass
  );
};

/** What tells this student from another with the same name, and why they may not be active. */
export function studentDetails(student: RegisteredStudent): string {
  return [
    student.status === "ACTIVE" ? null : STUDENT_STATUS_LABELS[student.status],
    currentClasses(student),
    student.guardianName && formatMessage(copyPt.formatGuardianIs, student.guardianName),
    bornOn(student.birthDate),
  ]
    .filter(Boolean)
    .join(" · ");
}
