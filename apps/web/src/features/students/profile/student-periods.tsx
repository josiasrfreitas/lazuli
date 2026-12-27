"use client";
import type { ReactElement } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { Badge, InlineSkeleton, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { BadgeVariant } from "@lazuli/ui";
import { trpc, type QueryResult } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  ALL_PERIODS,
  selectPeriod,
  type PeriodContract,
  type PeriodSelection,
  type StudentPeriod,
} from "./student-periods-model";
import styles from "./student-periods.module.css";

export type StudentPeriods = {
  query: QueryResult<StudentPeriod[]>;
  selection: PeriodSelection;
  choosePeriod: (key: string) => void;
  chooseContract: (id: string) => void;
};

/** The student's periods and which one the finance tab shows, kept in the URL. */
export function useStudentPeriods(studentId: string): StudentPeriods {
  const query = trpc.finance.studentPeriods.useQuery({ studentId }, { staleTime: 0 });
  const [period, setPeriod] = useQueryState("periodo", parseAsString);
  const [contract, setContract] = useQueryState("contrato", parseAsString);
  return {
    query,
    selection: selectPeriod(query.data ?? [], { period, contract }),
    choosePeriod: (key) => {
      void setPeriod(key);
      void setContract(null);
    },
    chooseContract: (id) => void setContract(id),
  };
}

const STATUS: Record<PeriodContract["status"], { label: string; variant: BadgeVariant }> = {
  CURRENT: { label: copyPt.current, variant: "success" },
  UPCOMING: { label: copyPt.contractStatusUpcoming, variant: "info" },
  ENDED: { label: copyPt.contractStatusEnded, variant: "neutral" },
  TERMINATED: { label: copyPt.contractStatusTerminated, variant: "warning" },
  PAUSED: { label: copyPt.contractStatusPaused, variant: "warning" },
};

export function StudentPeriodPicker({ periods }: { periods: StudentPeriods }): ReactElement | null {
  const { query, selection } = periods;
  if (query.isError) return null;
  if (!query.data) return <InlineSkeleton className="h-16 w-full" />;
  if (query.data.length === 0) return null;
  const allSelected = selection.period === null;
  return (
    <section className={styles.periods} aria-label={copyPt.studentPeriodsLabel}>
      <div className={styles.strip} role="group" aria-label={copyPt.studentPeriodsLabel}>
        {query.data.map((period) => (
          <PeriodButton
            key={period.key}
            period={period}
            pressed={selection.period?.key === period.key}
            onPress={() => periods.choosePeriod(period.key)}
          />
        ))}
        <button
          type="button"
          className={styles.period}
          aria-pressed={allSelected}
          onClick={() => periods.choosePeriod(ALL_PERIODS)}
        >
          <strong>{copyPt.periodAllContracts}</strong>
          <span>{copyPt.periodAllContractsHint}</span>
        </button>
      </div>
      {selection.period && <PeriodHeading {...{ periods, period: selection.period }} />}
    </section>
  );
}

function PeriodButton({
  period,
  pressed,
  onPress,
}: {
  period: StudentPeriod;
  pressed: boolean;
  onPress: () => void;
}): ReactElement {
  const contract = period.contracts[0];
  const status = contract ? STATUS[contract.status] : null;
  return (
    <button type="button" className={styles.period} aria-pressed={pressed} onClick={onPress}>
      <strong>{periodName(period)}</strong>
      <span title={classSummary(period)}>{classSummary(period)}</span>
      {status ? (
        <Badge variant={status.variant}>{status.label}</Badge>
      ) : (
        <Badge variant="warning">{copyPt.periodNoContract}</Badge>
      )}
    </button>
  );
}

function PeriodHeading({
  periods,
  period,
}: {
  periods: StudentPeriods;
  period: StudentPeriod;
}): ReactElement {
  const { contract } = periods.selection;
  return (
    <div className={styles.heading}>
      <div>
        <h3>
          {periodName(period)} · {classSummary(period)}
        </h3>
        <p>{contract ? contractLine(contract) : copyPt.periodNoContractHint}</p>
      </div>
      {period.contracts.length > 1 && (
        <SegmentedControl
          size="sm"
          aria-label={copyPt.periodContractChoice}
          value={contract?.id ?? null}
          onValueChange={(id) => id && periods.chooseContract(id)}
        >
          {period.contracts.map((row) => (
            <SegmentedControlItem key={row.id} value={row.id}>
              {formatMessage(
                copyPt.formatDateRange,
                formatDateOnlyBR(row.startsOn),
                formatDateOnlyBR(row.endsOn),
              )}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
    </div>
  );
}

export function periodName(period: StudentPeriod): string {
  return (
    period.name ??
    formatMessage(
      copyPt.formatDateRange,
      formatDateOnlyBR(period.startDate),
      formatDateOnlyBR(period.endDate),
    )
  );
}

function classSummary(period: StudentPeriod): string {
  if (period.classes.length === 0)
    return period.contracts.length > 0 ? copyPt.periodFinancialOnly : copyPt.noClass;
  return period.classes
    .map((row) => (row.stage ? `${row.className} · ${row.stage}` : row.className))
    .join(" + ");
}

function contractLine(contract: PeriodContract): string {
  return `${formatMessage(
    copyPt.formatContractTerm,
    formatDateOnlyBR(contract.startsOn),
    formatDateOnlyBR(contract.endsOn),
  )} · ${STATUS[contract.status].label}`;
}
