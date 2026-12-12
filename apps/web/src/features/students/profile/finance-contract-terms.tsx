import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { formatBRLFromCents as money } from "~/lib/format";
import { Button } from "@lazuli/ui";
import { FilePenLine } from "lucide-react";
import { ContractInvoice } from "./contract-invoice";

const ANNUAL_CONTRACT_MONTHS = 12;
type Summary = RouterOutputs["finance"]["studentSummary"];
type Contract = Summary["contracts"][number];

export function FinanceContractTerms({
  summary,
  prepare,
}: {
  summary: Summary;
  prepare: (contract: Contract) => void;
}): ReactElement {
  const visible = visibleFinanceContracts(summary);
  return (
    <div className="grid min-w-0 gap-5">
      {visible.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum contrato para exibir.</p>
      )}
      {visible.map((contract) => (
        <section key={contract.id} className="min-w-0" aria-label={contractLabel(contract)}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <ContractDetailsHeading contract={contract} />
            {contract.draftTerms && (
              <Button size="sm" onClick={() => prepare(contract)}>
                <FilePenLine aria-hidden="true" /> Preparar contrato
              </Button>
            )}
          </div>
          <ContractInvoice contract={contract} />
        </section>
      ))}
    </div>
  );
}

function ContractDetailsHeading({ contract }: { contract: Contract }): ReactElement {
  return (
    <div>
      <h3 className="text-sm font-semibold text-heading">{contractLabel(contract)}</h3>
      {contract.renegotiations?.[0] && (
        <p className="mt-1 text-caption text-muted-foreground">
          Último acordo: {contract.renegotiations[0].installmentCount} parcela(s) a{" "}
          {money(contract.renegotiations[0].newAmountCents)}
        </p>
      )}
    </div>
  );
}

function contractLabel(contract: Contract): string {
  if (contract.durationMonths === ANNUAL_CONTRACT_MONTHS) return "Contrato anual";
  if (contract.durationMonths)
    return `Contrato de ${contract.durationMonths} ${contract.durationMonths === 1 ? "mês" : "meses"}`;
  return "Contrato";
}
export function visibleFinanceContracts(summary: Summary): Contract[] {
  const current = summary.contracts.filter(
    (row) =>
      row.startsOn && row.endsOn && row.startsOn <= summary.asOf && row.endsOn >= summary.asOf,
  );
  return current.length > 0 ? current : summary.contracts.slice(0, 1);
}
