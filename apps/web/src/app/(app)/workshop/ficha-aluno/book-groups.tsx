"use client";
import { useId, useState, type ReactElement } from "react";
import { BookOpen, ChevronDown, DollarSign, Plus } from "lucide-react";
import { Badge, Button, DataTable } from "@lazuli/ui";
import { Meter, type Tone } from "~/features/analytics/meter";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { openRows, sum, type BookGroup } from "./charges";
import { chargeColumns, type ChargeHandlers } from "./charge-columns";
import styles from "./finance.module.css";

/** Books stay above the paginated tuition table, so paging never splits or hides one. */
export function BookGroups({
  groups,
  situations,
  opened,
  onToggle,
  onCharge,
  handlers,
}: {
  groups: BookGroup[];
  situations: InstallmentSituation[];
  opened: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onCharge: (group: BookGroup) => void;
  handlers: ChargeHandlers;
}): ReactElement {
  const [all, setAll] = useState(false);
  const settled = groups.filter((group) => !group.planned && openRows(group.rows).length === 0);
  const past = settled.filter((group) => !group.inUse);
  // Years of paid books would push the open charges down: they fold into one line.
  const folded = situations.length === 0 && past.length > 1 && !all;
  const shown = folded ? groups.filter((group) => !past.includes(group)) : groups;
  return (
    <ul className={`${styles.books} ${motion.stagger}`}>
      {shown.map((group) => (
        <Book
          key={group.id}
          {...{ group, situations, handlers, onCharge }}
          open={opened.has(group.id)}
          onToggle={() => onToggle(group.id)}
        />
      ))}
      {folded && (
        <li>
          <Button size="sm" variant="text" onClick={() => setAll(true)}>
            Mostrar {past.length} livros já quitados
          </Button>
        </li>
      )}
    </ul>
  );
}

type Summary = {
  status: string;
  tone: Tone;
  variant: "success" | "warning" | "destructive" | "info";
};
function summary(group: BookGroup): Summary {
  if (group.planned) return { status: "Sem cobrança", tone: "muted", variant: "warning" };
  const open = openRows(group.rows);
  if (open.length === 0) return { status: "Quitado", tone: "success", variant: "success" };
  if (open.some((row) => row.status === "OVERDUE"))
    return { status: "Vencido", tone: "danger", variant: "destructive" };
  return { status: "A vencer", tone: "info", variant: "info" };
}

function terms(group: BookGroup): string {
  if (group.planned) return `Combinado para ${group.planned.semester}`;
  const [first] = group.rows;
  if (group.rows.length === 1 || !first) return "À vista";
  return `${group.rows.length} parcelas de ${money(group.rows.at(-1)?.originalAmountCents ?? 0)}`;
}

function nextLine(group: BookGroup): string {
  const [next] = openRows(group.rows);
  if (!next) {
    const paidOn = group.rows.at(-1)?.paidOn;
    return paidOn ? `Pago em ${formatDateOnlyBR(paidOn)}` : "";
  }
  const date = formatDateOnlyBR(next.dueDate);
  return next.status === "OVERDUE"
    ? `Venceu em ${date} · ${next.overdueDays} dias de atraso`
    : `Próxima em ${date}`;
}

function Book({
  group,
  situations,
  open,
  onToggle,
  onCharge,
  handlers,
}: {
  group: BookGroup;
  situations: InstallmentSituation[];
  open: boolean;
  onToggle: () => void;
  onCharge: (group: BookGroup) => void;
  handlers: ChargeHandlers;
}): ReactElement {
  const panelId = useId();
  const total = group.planned?.cents ?? sum(group.rows, "originalAmountCents");
  const paid = sum(group.rows, "paidAmountCents");
  const { status, tone, variant } = summary(group);
  const [next] = openRows(group.rows);
  const rows = group.rows.filter(
    (row) => situations.length === 0 || situations.includes(row.status),
  );
  return (
    <li id={`livro-${group.id.replaceAll(" ", "-")}`} className={styles.book} data-open={open}>
      <div className={styles.bookRow}>
        <button
          type="button"
          className={styles.bookToggle}
          aria-expanded={group.planned ? undefined : open}
          aria-controls={group.planned ? undefined : panelId}
          disabled={Boolean(group.planned)}
          onClick={onToggle}
        >
          <BookOpen aria-hidden="true" className={styles.bookIcon} />
          <span className={styles.bookName}>
            <strong>{group.name}</strong>
            <small>
              {terms(group)}
              {group.inUse && " · livro em uso"}
            </small>
          </span>
          <span className={styles.bookPaid}>
            <span>
              <strong>{money(paid)}</strong> de {money(total)}
            </span>
            <Meter
              value={total > 0 ? paid / total : 0}
              tone={tone}
              label={`${money(paid)} pagos de ${money(total)}`}
            />
          </span>
          <span className={styles.bookNext}>
            <Badge variant={variant}>{status}</Badge>
            <small>{nextLine(group)}</small>
          </span>
          <ChevronDown aria-hidden="true" className={`${styles.bookChevron} ${motion.chevron}`} />
        </button>
        <div className={styles.bookAction}>
          {group.planned && (
            <Button size="sm" variant="secondary" onClick={() => onCharge(group)}>
              <Plus aria-hidden="true" /> Criar cobrança
            </Button>
          )}
          {next && !open && (
            <Button
              size="sm"
              variant={next.id === handlers.priorityId ? "primary" : "secondary"}
              aria-label={`Receber ${group.name}, parcela ${next.sequenceNumber} de ${next.scheduleTotal}`}
              onClick={() => handlers.onReceive(next)}
            >
              <DollarSign aria-hidden="true" /> Receber
            </Button>
          )}
        </div>
      </div>
      <div id={panelId} className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.bookTable}>
            <DataTable
              label={`Parcelas de ${group.name}`}
              columns={chargeColumns(handlers, { situations, book: true })}
              state={{ kind: "data", rows }}
              onRetry={() => undefined}
              errorTitle=""
              empty={{ title: "Nenhuma parcela", description: "" }}
            />
          </div>
        </div>
      </div>
    </li>
  );
}
