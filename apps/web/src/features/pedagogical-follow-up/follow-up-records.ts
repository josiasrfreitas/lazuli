import type { RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { FollowUpSelection } from "./student-navigation";

type OccurrenceRow = RouterOutputs["occurrences"]["list"]["rows"][number];
type InterventionRow = RouterOutputs["interventions"]["list"]["rows"][number];
export type FollowUpRecord = {
  id: string;
  title: string;
  /** When it happened, as a civil date. */
  date: string;
  author: string;
  /** Everything the search looks at. */
  text: string;
} & (
  | { kind: "occurrence"; status: OccurrenceRow["status"]; category: OccurrenceRow["category"] }
  | { kind: "intervention" }
);
export type FollowUpFilter = "all" | "open" | "intervention";

const DAY_MS = 86_400_000;
const DATE_LENGTH = 10;
const civilDate = (date: Date): string => date.toISOString().slice(0, DATE_LENGTH);

export function occurrenceRecord(
  row: Pick<
    OccurrenceRow,
    "id" | "title" | "account" | "status" | "category" | "occurredOn" | "createdAt"
  > & { classSession: { date: Date } | null; recordedBy: { name: string } },
): FollowUpRecord {
  return {
    kind: "occurrence",
    id: row.id,
    title: row.title,
    date: civilDate(row.classSession?.date ?? row.occurredOn ?? row.createdAt),
    author: row.recordedBy.name,
    status: row.status,
    category: row.category,
    text: searchable(`${row.title} ${row.account} ${row.recordedBy.name}`),
  };
}

export function interventionRecord(
  row: Pick<InterventionRow, "id" | "title" | "treatment" | "performedOn"> & {
    responsible: { name: string };
  },
): FollowUpRecord {
  return {
    kind: "intervention",
    id: row.id,
    title: row.title,
    date: civilDate(row.performedOn),
    author: row.responsible.name,
    text: searchable(`${row.title} ${row.treatment} ${row.responsible.name}`),
  };
}

export function newestFirst(records: readonly FollowUpRecord[]): FollowUpRecord[] {
  return records.toSorted((left, right) => right.date.localeCompare(left.date));
}

export function filterRecords(
  records: readonly FollowUpRecord[],
  { filter, search }: { filter: FollowUpFilter; search: string },
): FollowUpRecord[] {
  const words = searchable(search).split(" ").filter(Boolean);
  return records.filter(
    (record) => matchesFilter(record, filter) && words.every((word) => record.text.includes(word)),
  );
}

function matchesFilter(record: FollowUpRecord, filter: FollowUpFilter): boolean {
  if (filter === "open") return record.kind === "occurrence" && record.status !== "CLOSED";
  return filter === "all" || record.kind === filter;
}

function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

export function isSelected(record: FollowUpRecord, selection: FollowUpSelection | null): boolean {
  return selection?.kind === record.kind && selection.id === record.id;
}

/** What the folded section says: is anything open, was it cared for, what came last. */
export function followUpSummary(records: readonly FollowUpRecord[], today: string): string {
  const occurrences = records.filter((record) => record.kind === "occurrence");
  const open = occurrences.filter((record) => record.status !== "CLOSED").length;
  const interventions = records.length - occurrences.length;
  const [latest] = newestFirst(occurrences);
  if (!latest)
    return interventions > 0
      ? `${copyPt.noIncidentYet} · ${interventionCount(interventions)}`
      : copyPt.noIncidentYet;
  return [
    open === 0
      ? copyPt.noneStillOpen
      : formatMessage(copyPt.formatOpenOf, open, occurrences.length),
    interventionCount(interventions),
    latestText(latest, today),
  ].join(" · ");
}

function interventionCount(count: number): string {
  return count === 1
    ? copyPt.oneIntervention
    : formatMessage(copyPt.formatInterventionCount, count);
}

function latestText({ date, title }: FollowUpRecord, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);
  if (days <= 0) return formatMessage(copyPt.formatLatestRecordToday, title);
  if (days === 1) return formatMessage(copyPt.formatLatestRecordYesterday, title);
  return formatMessage(copyPt.formatLatestRecordDaysAgo, days, title);
}
