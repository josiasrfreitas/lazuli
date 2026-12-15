import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { cn } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { visibleFinanceContracts } from "./finance-contracts";
import styles from "./finance-overview.module.css";

type Summary = RouterOutputs["finance"]["studentSummary"];
const NOT_INFORMED = copyPt.notReported;
const FULL_SCHOLARSHIP_PCT = 100;
const monthYear = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatMonthYear(date: string): string {
  const formatted = monthYear.format(new Date(`${date}T00:00:00Z`));
  return formatted.charAt(0).toLocaleUpperCase("pt-BR") + formatted.slice(1);
}

type Contract = Summary["contracts"][number];

export function contractPeriod({ startsOn, endsOn }: Contract): string {
  const [start, end] = [startsOn, endsOn].map((date) =>
    date ? formatMonthYear(date) : NOT_INFORMED,
  );
  return `${start} → ${end}`;
}

export function monthlyDueLabel(contract: Contract): string {
  if (contract.scholarshipPct === FULL_SCHOLARSHIP_PCT) return "Bolsa integral · sem cobrança";
  const tuition = contract.schedules.find((schedule) => schedule.kind === "TUITION");
  return tuition?.dueDay
    ? formatMessage(copyPt.formatDayOfEachMonth, tuition.dueDay)
    : NOT_INFORMED;
}

export function FinanceContractDates({
  summary,
  arrival,
}: {
  summary: Summary;
  arrival: string | undefined;
}): ReactElement | null {
  const contracts = visibleFinanceContracts(summary);
  if (contracts.length === 0) return null;
  return (
    <div className={styles.contractDates}>
      {contracts.map((contract) => (
        <dl
          key={contract.id}
          aria-label={copyPt.contractConditions}
          className={styles.contractDatesRow}
        >
          <div>
            <dt>{copyPt.durationOfTheContract}</dt>
            <dd className={arrival}>{contractPeriod(contract)}</dd>
          </div>
          <div>
            <dt>{copyPt.monthlyDueDate}</dt>
            <dd className={cn(styles.dueValue, arrival)}>{monthlyDueLabel(contract)}</dd>
          </div>
          <div>
            <dt>{copyPt.payer}</dt>
            <dd className={arrival}>{contract.payerName}</dd>
          </div>
        </dl>
      ))}
    </div>
  );
}
