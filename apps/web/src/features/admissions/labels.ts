import copyPt from "../../i18n/pt";
import { leadSourceLabels } from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
export type Candidate = RouterOutputs["admissions"]["byId"];
export type CandidateRow = RouterOutputs["admissions"]["list"]["rows"][number];
export const weekdays = [
  { value: "MONDAY", label: copyPt.monday },
  { value: "TUESDAY", label: copyPt.tuesday },
  { value: "WEDNESDAY", label: copyPt.wednesday },
  { value: "THURSDAY", label: copyPt.thursday },
  { value: "FRIDAY", label: copyPt.friday },
  { value: "SATURDAY", label: copyPt.saturday },
  { value: "SUNDAY", label: copyPt.sunday },
];
export const statusLabels = {
  WAITING: copyPt.active,
  ENROLLED: copyPt.enrolled,
  ARCHIVED: copyPt.archived,
};
export const leadInterestLabels = {
  UNKNOWN: copyPt.notReported,
  LOW: copyPt.low,
  MEDIUM: copyPt.medium,
  HIGH: copyPt.high,
};
export const visitLabels = {
  SCHEDULED: copyPt.scheduledFeminine,
  ATTENDED: copyPt.attended,
  ABSENT: copyPt.noShow,
  CANCELLED: copyPt.cancelledFeminine,
};
const ISO_DATE_LENGTH = 10;
const ISO_TIME_START = 11;
const ISO_TIME_END = 16;
export const dateOnly = (value: Date | null): string =>
  value ? value.toISOString().slice(0, ISO_DATE_LENGTH) : "";
export const dateLabel = (value: Date | string | null): string =>
  value === null
    ? copyPt.undefined
    : (typeof value === "string" ? value : dateOnly(value)).split("-").toReversed().join("/");
export const timeLabel = (value: Date): string =>
  value.toISOString().slice(ISO_TIME_START, ISO_TIME_END);
export const dayLabel = (value: string): string =>
  weekdays.find((day) => day.value === value)?.label ?? value;

export function interestLabel(value: CandidateRow["scheduleType"]): string {
  if (!value) return copyPt.formatToBeDefined2;
  if (value === "VIP") return "VIP";
  return value === "REGULAR" ? copyPt.regular : copyPt.custom;
}
export function formatLabel(value: CandidateRow["format"]): string {
  if (!value) return copyPt.formatToBeDefined;
  return value === "IN_PERSON" ? copyPt.inPerson : copyPt.online;
}

export function leadSourceLabel({
  source,
  sourceDetail,
}: Pick<Candidate, "source" | "sourceDetail">): string {
  if (!source) return "";
  return source === "OTHER" && sourceDetail ? sourceDetail : leadSourceLabels[source];
}
