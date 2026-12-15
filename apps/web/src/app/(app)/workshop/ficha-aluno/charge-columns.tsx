"use client";
import type { ReactElement } from "react";
import { DollarSign, Handshake, Paperclip, ReceiptText } from "lucide-react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, type DataTableColumn } from "@lazuli/ui";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { financeColumns } from "~/features/students/profile/finance-columns";
import { formatDateOnlyBR } from "~/lib/format";
import { negotiable, type Charge } from "./charges";
import styles from "./ficha.module.css";

export type ChargeHandlers = {
  priorityId: string | undefined;
  onReceive: (row: Charge) => void;
  onNegotiate: (row: Charge) => void;
  onAttach: (row: Charge) => void;
  onReceipt: (row: Charge) => void;
};

function subject(row: Charge): string {
  const part = `parcela ${row.sequenceNumber} de ${row.scheduleTotal}`;
  const what = row.material ? `${row.material.name}, ${part}` : `mensalidade, ${part}`;
  return `${what}, vencimento ${formatDateOnlyBR(row.dueDate)}`;
}

/** Today's columns; only the actions change. Inside a book, the first column counts installments. */
export function chargeColumns(
  handlers: ChargeHandlers,
  { situations, book = false }: { situations: InstallmentSituation[]; book?: boolean },
): DataTableColumn<Charge>[] {
  const none = (): void => undefined;
  const base = financeColumns({ onReceive: none, onViewProof: none, onTreat: none, situations });
  return [
    ...base
      .filter((column) => column.id !== "action")
      .map((column) => {
        const typed = column as DataTableColumn<Charge>;
        if (!book || column.id !== "kind") return typed;
        return {
          ...typed,
          header: "Parcela",
          cell: (row: Charge) => (
            <span className="font-medium">
              {row.scheduleTotal === 1
                ? "À vista"
                : `${row.sequenceNumber} de ${row.scheduleTotal}`}
            </span>
          ),
        };
      }),
    {
      id: "action",
      header: <span className="sr-only">Ações</span>,
      width: "wide",
      cell: (row) => <ChargeAction row={row} handlers={handlers} />,
    },
  ];
}

function ChargeAction({
  row,
  handlers,
}: {
  row: Charge;
  handlers: ChargeHandlers;
}): ReactElement | null {
  if (row.status === "PAID") return <ProofAction row={row} handlers={handlers} />;
  if (row.collectibleBalanceCents <= 0) return null;
  return (
    <div className={styles.rowActions}>
      {negotiable(row) && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Negociar ${subject(row)}`}
          onClick={() => handlers.onNegotiate(row)}
        >
          <Handshake aria-hidden="true" /> Negociar
        </Button>
      )}
      <Button
        size="sm"
        variant={row.id === handlers.priorityId ? "primary" : "secondary"}
        aria-label={`Receber ${subject(row)}`}
        onClick={() => handlers.onReceive(row)}
      >
        <DollarSign aria-hidden="true" /> Receber
      </Button>
    </div>
  );
}

function ProofAction({ row, handlers }: { row: Charge; handlers: ChargeHandlers }): ReactElement {
  if (row.proof)
    return (
      <div className={styles.rowActions}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Ver comprovante: ${subject(row)}`}
          onClick={() => handlers.onReceipt(row)}
        >
          <ReceiptText aria-hidden="true" /> Ver comprovante
        </Button>
      </div>
    );
  return (
    <div className={styles.rowActions}>
      <Button
        size="sm"
        variant="text"
        aria-label={`Detalhes do recebimento: ${subject(row)}`}
        onClick={() => handlers.onReceipt(row)}
      >
        Detalhes
      </Button>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Anexar comprovante: ${subject(row)}`}
              onClick={() => handlers.onAttach(row)}
            />
          }
        >
          <Paperclip aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Anexar comprovante</TooltipContent>
      </Tooltip>
    </div>
  );
}
