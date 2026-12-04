import type { ReactElement } from "react";
import Link from "next/link";
import { Badge, type BadgeVariant } from "@lazuli/ui";
import type { ContractRow } from "./contracts-table";
import styles from "./contracts-table.module.css";

type Outlook = NonNullable<ContractRow["materialOutlook"]>;
type Status = { label: string; variant: BadgeVariant };
const STATUS = {
  ACQUIRE: { label: "A adquirir", variant: "info" },
  DEFINE_STAGE: { label: "Definir estágio", variant: "warning" },
  ACQUIRED: { label: "Adquirido", variant: "success" },
  CONTINUES: { label: "Mantém o livro", variant: "neutral" },
  LATER: { label: "Previsto", variant: "neutral" },
  NO_PLAN: { label: "Sem previsão", variant: "neutral" },
  TRACK_END: { label: "Fim da trilha", variant: "neutral" },
} as const satisfies Record<Outlook[number]["status"], Status>;

type Props = { row: ContractRow; purchases: ContractRow["materials"]; outlook: Outlook };

function summaryStatus({ row, purchases, outlook }: Props): Status {
  for (const status of ["ACQUIRE", "DEFINE_STAGE"] as const) {
    if (outlook.some((book) => book.status === status)) return STATUS[status];
  }
  const slots = row.plannedBooks ?? [];
  const planned = plannedStatus(slots);
  if (planned) return planned;
  for (const status of ["NO_PLAN", "LATER", "CONTINUES", "ACQUIRED", "TRACK_END"] as const) {
    if (outlook.some((book) => book.status === status)) return STATUS[status];
  }
  if (slots.some((slot) => slot.acquired)) return STATUS.ACQUIRED;
  if (purchases.length > 0) return { label: "Aquisição registrada", variant: "neutral" };
  return row.serviceStatus === "ENDED"
    ? { label: "Sem registro", variant: "neutral" }
    : { label: "A definir", variant: "warning" };
}

const OUTLOOK_DETAIL = {
  ACQUIRE: "Adquirir próximo livro",
  DEFINE_STAGE: "Definir o próximo estágio na formação de turmas",
  ACQUIRED: "Próximo livro adquirido",
  CONTINUES: "Continua com o mesmo livro",
  LATER: "Acompanhar no fim do estágio",
  NO_PLAN: "Definir a previsão de término do estágio PPT",
  TRACK_END: "Último estágio da trilha",
} satisfies Record<Outlook[number]["status"], string>;

export function ContractMaterial(props: Props): ReactElement {
  const { row, purchases, outlook } = props;
  const status = summaryStatus(props);
  const slots = row.plannedBooks ?? [];
  const individuallyPurchased = new Set(
    purchases.flatMap((sale) => (sale.stageIds?.length === 1 ? sale.stageIds : [])),
  );
  const nextBooks = new Set(
    outlook.flatMap((item) => (item.status === "ACQUIRED" && item.stageId ? [item.stageId] : [])),
  );
  return (
    <div className={styles.material}>
      <span className={styles.caption}>Material</span>
      <details className={styles.history} data-contract-material="">
        <summary>
          <Badge variant={status.variant}>{status.label}</Badge>
        </summary>
        <ul className={styles.materialDetails}>
          {outlook
            .filter(
              (item) =>
                item.status !== "ACQUIRED" ||
                !item.stageId ||
                !individuallyPurchased.has(item.stageId),
            )
            .map((item) => (
              <li key={item.enrollmentId}>
                {item.name && <strong>{item.name} · </strong>}
                {item.status === "DEFINE_STAGE" ? (
                  <Link href="/turmas/formacao" className="text-interactive underline">
                    {OUTLOOK_DETAIL[item.status]}
                  </Link>
                ) : (
                  OUTLOOK_DETAIL[item.status]
                )}
              </li>
            ))}
          {slots
            .filter(
              (slot) =>
                !slot.acquired ||
                !purchases.some((sale) => slot.stageId && sale.stageIds?.includes(slot.stageId)),
            )
            .map((slot) => (
              <li key={slot.semester}>
                <strong>
                  {slot.semester}º sem. · {slot.name}
                </strong>{" "}
                {slotLabel(slot)}
              </li>
            ))}
          {purchases.map((sale) => (
            <li key={sale.id}>
              {sale.stageIds?.length === 1 &&
                sale.stageIds.some((id) => nextBooks.has(id)) &&
                "Próximo livro · "}
              <strong>{sale.name}</strong> · {sale.paymentLabel ?? "Aquisição registrada"}
            </li>
          ))}
          {outlook.length + slots.length + purchases.length === 0 && (
            <li>
              {row.serviceStatus === "ENDED"
                ? "Contrato encerrado sem registro de material."
                : "Nenhum livro ou aquisição informado neste contrato."}
            </li>
          )}
        </ul>
      </details>
    </div>
  );
}

function plannedStatus(slots: NonNullable<ContractRow["plannedBooks"]>): Status | null {
  const needed = slots.filter((slot) => !slot.acquired);
  if (needed.some((slot) => !slot.stageId || !slot.acquisitionSemester))
    return { label: "A definir", variant: "warning" };
  if (needed.length > 0) return STATUS.LATER;
  return null;
}

function slotLabel(slot: NonNullable<ContractRow["plannedBooks"]>[number]): string {
  if (slot.acquired) return "Adquirido";
  if (slot.acquisitionSemester)
    return `${slot.name ? "" : "Definir livro · "}Pagamento no ${slot.acquisitionSemester}º sem.`;
  return slot.name ? "Pagamento a definir" : "Definir livro e pagamento";
}
