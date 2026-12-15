"use client";
import type { ReactElement } from "react";
import { Download, Paperclip } from "lucide-react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import type { Charge } from "./charges";
import { RecordDialog } from "./record-dialog";
import styles from "./finance.module.css";

/** What only the old "Recebimentos" view showed, next to the charge it settled. */
export function ReceiptDialog({
  row,
  onClose,
  onAttach,
}: {
  row: Charge | null;
  onClose: () => void;
  onAttach: (row: Charge) => void;
}): ReactElement {
  const facts: [string, string][] = row
    ? [
        ["Recebido em", formatDateOnlyBR(row.paidOn ?? undefined)],
        ["Valor", money(row.paidAmountCents)],
        ["Forma", "Pix"],
        ["Pagador", row.payer.name],
        ["Pix feito por", "Helena Moura"],
        ["Registrado por", "Secretaria, no mesmo dia"],
      ]
    : [];
  return (
    <RecordDialog
      open={row !== null}
      title="Recebimento"
      description={
        row?.material?.name ?? (row && `Mensalidade ${row.sequenceNumber} de ${row.scheduleTotal}`)
      }
      onClose={onClose}
      footer={
        row && (
          <Button variant="secondary" onClick={() => onAttach(row)}>
            <Paperclip aria-hidden="true" />
            {row.proof ? "Anexar outro comprovante" : "Anexar comprovante"}
          </Button>
        )
      }
    >
      <dl className={styles.receiptFacts}>
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {row?.proof ? (
        <div className={styles.proof}>
          <span>
            <strong>comprovante-pix.pdf</strong>
            <small>184 KB</small>
          </span>
          <Button size="sm" variant="ghost">
            <Download aria-hidden="true" /> Baixar
          </Button>
        </div>
      ) : (
        <p className="text-caption text-muted-foreground">Nenhum comprovante anexado.</p>
      )}
    </RecordDialog>
  );
}

const ENTRIES = [
  { date: "05/12/2026", text: "Recebimento de R$ 140,00 por Pix · Connect 3, parcela 1 de 3" },
  { date: "10/11/2026", text: "Recebimento de R$ 220,00 cancelado: lançado em duplicidade" },
  { date: "10/11/2026", text: "Recebimento de R$ 220,00 por Pix · mensalidade 2 de 12" },
  { date: "22/10/2026", text: "Tratativa: vencimento da mensalidade 2 mantido, multa perdoada" },
];
/** Cancelled receipts and treatments have no charge row of their own, so they live here. */
export function FinanceHistoryDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): ReactElement {
  return (
    <RecordDialog
      open={open}
      title="Histórico financeiro"
      description="Recebimentos, cancelamentos e tratativas, do mais recente ao mais antigo."
      onClose={onClose}
    >
      <ol className={styles.history}>
        {ENTRIES.map((entry) => (
          <li key={entry.text}>
            <time>{entry.date}</time>
            <span>{entry.text}</span>
          </li>
        ))}
      </ol>
    </RecordDialog>
  );
}
