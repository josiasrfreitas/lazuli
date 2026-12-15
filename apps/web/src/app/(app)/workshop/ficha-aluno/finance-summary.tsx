"use client";
import type { ReactElement } from "react";
import { CheckCircle2, CircleAlert, History } from "lucide-react";
import { Button } from "@lazuli/ui";
import { TweenedValue } from "~/features/analytics/card-frame";
import overview from "~/features/students/profile/finance-overview.module.css";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { openRows, sum, type Charge } from "./charges";
import type { Contract } from "./model";
import styles from "./finance.module.css";

export function FinanceSummary({
  rows,
  contracts,
  onHistory,
}: {
  rows: Charge[];
  contracts: Contract[];
  onHistory: () => void;
}): ReactElement {
  const open = openRows(rows);
  const late = open.filter((row) => row.status === "OVERDUE");
  const next = open.find((row) => row.status !== "OVERDUE");
  const paid = rows.filter((row) => row.status === "PAID").length;
  const Icon = late.length > 0 ? CircleAlert : CheckCircle2;
  const lateNote =
    late.length === 1 ? "1 cobrança em atraso" : `${late.length} cobranças em atraso`;
  const paidNote =
    paid === 1
      ? "1 cobrança paga, no vencimento"
      : `${paid} cobranças pagas, todas até o vencimento`;
  const facts = [
    {
      term: "Total vencido",
      value: sum(late, "collectibleBalanceCents"),
      note: late.length > 0 ? lateNote : "Nenhuma cobrança em atraso",
      overdue: late.length > 0,
    },
    {
      term: "Próximo vencimento",
      value: next?.collectibleBalanceCents ?? 0,
      note: next ? formatDateOnlyBR(next.dueDate) : "Nada a vencer",
    },
    {
      term: "Saldo a receber",
      value: sum(open, "collectibleBalanceCents"),
      note: "Inclui cobranças vencidas e a vencer",
    },
  ];
  return (
    <section aria-label="Resumo financeiro" className={overview.overview}>
      <div className={overview.heading}>
        <div>
          <h2 className="flex items-center gap-3 font-display text-2xl font-medium text-heading">
            {late.length > 0 ? "Em atraso" : "Em dia"}
            <Icon
              className={`size-5 shrink-0 ${late.length > 0 ? "text-destructive" : "text-success"}`}
              aria-hidden="true"
            />
          </h2>
          <p className="mt-1 text-caption text-muted-foreground">
            {paid === 0 ? "Nenhum recebimento ainda" : paidNote}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onHistory}>
          <History aria-hidden="true" /> Histórico
        </Button>
      </div>
      <div className={overview.overviewFacts}>
        <dl className={overview.essentials}>
          {facts.map(({ term, value, note, overdue }) => (
            <div key={term} data-overdue={overdue || undefined}>
              <dt>{term}</dt>
              <dd>
                <b className={styles.money}>
                  <TweenedValue value={value} format={(cents) => money(Math.round(cents))} />
                </b>
              </dd>
              <span>{note}</span>
            </div>
          ))}
        </dl>
        <div className={overview.contractDates}>
          {contracts.map((contract) => (
            <ContractDates key={contract.id} contract={contract} />
          ))}
        </div>
      </div>
    </section>
  );
}

function ContractDates({ contract }: { contract: Contract }): ReactElement {
  return (
    <dl className={overview.contractDatesRow}>
      {[
        ["Vigência", contract.period],
        ["Vencimento mensal", contract.due],
        ["Pagador", contract.payer],
      ].map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
