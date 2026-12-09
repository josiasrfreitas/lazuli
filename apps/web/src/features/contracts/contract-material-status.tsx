import type { ReactElement } from "react";
import { Badge, type BadgeVariant } from "@lazuli/ui";
import type { ContractRow } from "./contracts-table";
import styles from "./contracts-table.module.css";

type Outlook = NonNullable<ContractRow["materialOutlook"]>;
type Status = { label: string; variant: BadgeVariant };
const STATUS = {
  ACQUIRE: { label: "A adquirir", variant: "info" },
  ACQUIRED: { label: "Adquirido", variant: "success" },
  REPEAT: { label: "Repetente", variant: "neutral" },
  LATER: { label: "Previsto", variant: "neutral" },
  NO_PLAN: { label: "Cronograma ausente", variant: "warning" },
  TRACK_END: { label: "Último estágio", variant: "neutral" },
} as const satisfies Record<Outlook[number]["status"], Status>;

/** Statuses whose next book differs from the current one, so its code is worth showing. */
const SHOWS_NEXT_BOOK = new Set<Outlook[number]["status"]>(["ACQUIRE", "ACQUIRED", "LATER"]);

type Props = { row: ContractRow; purchases: ContractRow["materials"]; outlook: Outlook };

/** Without a current enrollment, only what the contract itself recorded can be summarized. */
function contractStatus({ row, purchases }: Props): Status {
  const needed = (row.plannedBooks ?? []).filter((slot) => !slot.acquired);
  if (needed.some((slot) => !slot.stageId || !slot.acquisitionSemester))
    return { label: "A definir", variant: "warning" };
  if (needed.length > 0) return STATUS.LATER;
  if ((row.plannedBooks ?? []).some((slot) => slot.acquired)) return STATUS.ACQUIRED;
  if (purchases.length > 0) return { label: "Aquisição registrada", variant: "neutral" };
  return row.serviceStatus === "ENDED"
    ? { label: "Sem registro", variant: "neutral" }
    : { label: "A definir", variant: "warning" };
}

export function ContractMaterial(props: Props): ReactElement {
  const { outlook } = props;
  return (
    <div className={styles.material}>
      <span className={styles.caption}>Próximo material</span>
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
