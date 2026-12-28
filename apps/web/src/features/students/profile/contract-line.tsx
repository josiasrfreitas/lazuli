"use client";
import type { ReactElement } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { SlidersHorizontal } from "lucide-react";
import {
  Badge,
  Button,
  InlineSkeleton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type BadgeVariant,
} from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  ALL_CONTRACTS,
  selectContract,
  studentContracts,
  type ContractSelection,
  type StudentContract,
} from "./student-contracts-model";
import styles from "./contract-line.module.css";

export type StudentContracts = {
  contracts: StudentContract[];
  selection: ContractSelection;
  /** False until it is known which contract the URL names. */
  ready: boolean;
  loading: boolean;
  choose: (id: string) => void;
};

/** The student's contracts and the one the table is narrowed to, kept in the URL. */
export function useStudentContracts(studentId: string): StudentContracts {
  const query = trpc.finance.studentPeriods.useQuery({ studentId }, { staleTime: 0 });
  const [wanted, setWanted] = useQueryState("contrato", parseAsString);
  const contracts = studentContracts(query.data ?? []);
  return {
    contracts,
    selection: selectContract(contracts, wanted),
    ready: wanted === null || !query.isPending,
    loading: query.isPending,
    choose: (id) => void setWanted(id === ALL_CONTRACTS ? null : id),
  };
}

const STATUS: Record<StudentContract["status"], { label: string; variant: BadgeVariant }> = {
  CURRENT: { label: copyPt.current, variant: "success" },
  UPCOMING: { label: copyPt.contractStatusUpcoming, variant: "info" },
  ENDED: { label: copyPt.contractStatusEnded, variant: "neutral" },
  COMPLETED: { label: copyPt.completed, variant: "neutral" },
  TERMINATED: { label: copyPt.contractStatusTerminated, variant: "warning" },
  PAUSED: { label: copyPt.contractStatusPaused, variant: "warning" },
};

function term({ startsOn, endsOn }: StudentContract): string {
  return formatMessage(
    copyPt.formatDateRange,
    formatDateOnlyBR(startsOn),
    formatDateOnlyBR(endsOn),
  );
}
export function contractName(contract: StudentContract): string {
  return `${term(contract)} · ${STATUS[contract.status].label}`;
}

/** Narrows the table; with a single contract there is nothing to choose. */
export function ContractPicker({
  contracts,
  selection,
  choose,
}: Pick<StudentContracts, "contracts" | "selection" | "choose">): ReactElement | null {
  if (contracts.length === 0) return null;
  const items = [
    { value: ALL_CONTRACTS, label: copyPt.periodAllContracts },
    ...contracts.map((row) => ({ value: row.id, label: contractName(row) })),
  ];
  return (
    <Select
      items={items}
      value={selection.chosen?.id ?? ALL_CONTRACTS}
      onValueChange={(value) => value && choose(value)}
    >
      <SelectTrigger
        size="sm"
        render={<button className={styles.picker} type="button" />}
        aria-label={copyPt.contractPickerLabel}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The one place to change a contract: dates, installments and terms open from here. */
export function ContractLine({
  contracts: { selection, loading },
  onEdit,
}: {
  contracts: StudentContracts;
  onEdit: (contract: StudentContract) => void;
}): ReactElement | null {
  if (loading) return <InlineSkeleton shape="block" className="h-14 w-full" />;
  const { focus } = selection;
  if (!focus) return null;
  const { label, variant } = STATUS[focus.status];
  return (
    <section className={styles.line} aria-label={copyPt.contract}>
      <div>
        <h3>
          {copyPt.contract} {term(focus)}
        </h3>
        {focus.classes.length > 0 && <p>{focus.classes.join(" + ")}</p>}
      </div>
      <Badge variant={variant}>{label}</Badge>
      <Button size="sm" variant="secondary" onClick={() => onEdit(focus)}>
        <SlidersHorizontal aria-hidden="true" /> {copyPt.editContract}
      </Button>
    </section>
  );
}
