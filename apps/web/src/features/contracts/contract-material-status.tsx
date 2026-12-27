import copyPt from "../../i18n/pt";
import type { ContractRow } from "./contracts-table";

type Outlook = NonNullable<ContractRow["materialOutlook"]>;
type Tone = "info" | "success" | "warning" | "neutral";
type Status = { label: string; variant: Tone };
const STATUS = {
  ACQUIRE: { label: copyPt.contractsBookToBuy, variant: "warning" },
  ACQUIRED: { label: copyPt.contractsBookBought, variant: "success" },
  AWAITING_PAYMENT: { label: copyPt.contractsBookUnpaid, variant: "warning" },
  REPEAT: { label: copyPt.contractsBookRepeats, variant: "neutral" },
  LATER: { label: copyPt.contractsBookLater, variant: "neutral" },
  NO_PLAN: { label: copyPt.contractsBookNoTimetable, variant: "warning" },
  TRACK_END: { label: copyPt.lastStage, variant: "neutral" },
} as const satisfies Record<Outlook[number]["status"], Status>;
const UNDECIDED: Status = { label: copyPt.bookToSet, variant: "warning" };

/** Statuses whose next book differs from the current one, so its code is worth showing. */
const SHOWS_NEXT_BOOK = new Set<Outlook[number]["status"]>([
  "ACQUIRE",
  "ACQUIRED",
  "AWAITING_PAYMENT",
  "LATER",
]);

export type MaterialLine = Status & {
  id: string;
  code: string | null;
  name: string | null;
  toBuy: boolean;
};
type Books = {
  row: ContractRow;
  purchases: ContractRow["materials"];
  /** Of the student's current classes; it is told once, beside one of the enrollments. */
  outlook: Outlook;
};

/** Without a current class, only what the contract itself recorded can be summarized. */
function contractStatus({ row, purchases }: Omit<Books, "outlook">): Status | null {
  if (row.contractId === null) return null;
  const planned = row.plannedBooks ?? [];
  const needed = planned.filter((slot) => !slot.acquired && !slot.awaitingPayment);
  if (needed.some((slot) => !slot.stageId || !slot.acquisitionSemester)) return UNDECIDED;
  if (needed.length > 0) return STATUS.LATER;
  if (planned.some((slot) => slot.awaitingPayment)) return STATUS.AWAITING_PAYMENT;
  if (planned.some((slot) => slot.acquired)) return STATUS.ACQUIRED;
  if (purchases.length > 0) return { label: copyPt.registeredAcquisition, variant: "neutral" };
  return row.serviceStatus === "ENDED" ? null : UNDECIDED;
}

export function materialLines({ row, purchases, outlook }: Books): MaterialLine[] {
  if (outlook.length > 0)
    return outlook.map((item) => ({
      ...STATUS[item.status],
      id: item.enrollmentId,
      code: SHOWS_NEXT_BOOK.has(item.status) ? item.code : null,
      name: item.name,
      toBuy: item.status === "ACQUIRE",
    }));
  const status = contractStatus({ row, purchases });
  return status ? [{ ...status, id: row.id, code: null, name: null, toBuy: false }] : [];
}
