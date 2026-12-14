import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Badge, type BadgeVariant } from "@lazuli/ui";
import type { ContractRow } from "./contracts-table";
import styles from "./contracts-table.module.css";

type Outlook = NonNullable<ContractRow["materialOutlook"]>;
type Status = { label: string; variant: BadgeVariant };
const STATUS = {
  ACQUIRE: { label: copyPt.purchasing, variant: "info" },
  ACQUIRED: { label: copyPt.acquired, variant: "success" },
  AWAITING_PAYMENT: { label: copyPt.awaitingPayment, variant: "warning" },
  REPEAT: { label: copyPt.repeatingStudent, variant: "neutral" },
  LATER: { label: copyPt.expected2, variant: "neutral" },
  NO_PLAN: { label: copyPt.timetableMissing, variant: "warning" },
  TRACK_END: { label: copyPt.lastStage, variant: "neutral" },
} as const satisfies Record<Outlook[number]["status"], Status>;

/** Statuses whose next book differs from the current one, so its code is worth showing. */
const SHOWS_NEXT_BOOK = new Set<Outlook[number]["status"]>([
  "ACQUIRE",
  "ACQUIRED",
  "AWAITING_PAYMENT",
  "LATER",
]);

type Props = { row: ContractRow; purchases: ContractRow["materials"]; outlook: Outlook };

/** Without a current enrollment, only what the contract itself recorded can be summarized. */
function contractStatus({ row, purchases }: Props): Status {
  const needed = (row.plannedBooks ?? []).filter((slot) => !slot.acquired && !slot.awaitingPayment);
  if (needed.some((slot) => !slot.stageId || !slot.acquisitionSemester))
    return { label: copyPt.tbd, variant: "warning" };
  if (needed.length > 0) return STATUS.LATER;
  if ((row.plannedBooks ?? []).some((slot) => slot.awaitingPayment)) return STATUS.AWAITING_PAYMENT;
  if ((row.plannedBooks ?? []).some((slot) => slot.acquired)) return STATUS.ACQUIRED;
  if (purchases.length > 0) return { label: copyPt.registeredAcquisition, variant: "neutral" };
  return row.serviceStatus === "ENDED"
    ? { label: copyPt.noLog, variant: "neutral" }
    : { label: copyPt.tbd, variant: "warning" };
}

export function ContractMaterial(props: Props): ReactElement {
  const { outlook } = props;
  return (
    <div className={styles.material}>
      <span className={styles.caption}>{copyPt.nextMaterial}</span>
      {outlook.length === 0 ? (
        <MaterialLine status={contractStatus(props)} code={null} name={null} />
      ) : (
        outlook.map((item) => (
          <MaterialLine
            key={item.enrollmentId}
            status={STATUS[item.status]}
            code={SHOWS_NEXT_BOOK.has(item.status) ? item.code : null}
            name={item.name}
          />
        ))
      )}
    </div>
  );
}

function MaterialLine({
  status,
  code,
  name,
}: {
  status: Status;
  code: string | null;
  name: string | null;
}): ReactElement {
  return (
    <div className={styles.materialLine}>
      <Badge variant={status.variant}>{status.label}</Badge>
      {code && (
        <abbr title={name ?? undefined} className={styles.materialCode}>
          {code}
        </abbr>
      )}
    </div>
  );
}
