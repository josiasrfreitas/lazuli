"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import {
  cn,
  tableHeadClassName,
  TableContainer,
  TablePagination,
  DataTable,
  type DataTableState,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { contractListInput, type ContractFilters } from "./contract-filters";
import { ContractGroup } from "./contract-record";
import styles from "./contracts-table.module.css";

const PAGE_SIZE = 25;
export type ContractRow = RouterOutputs["finance"]["listContracts"]["rows"][number];

export function ContractsTable({ filters }: { filters: ContractFilters }): ReactElement {
  const { search, payerId, studentId, startsFrom, endsTo, status } = filters;
  const list = trpc.finance.listContracts.useQuery(contractListInput(filters));
  const filtered = [
    filters.followUp,
    filters.materialState,
    filters.scheduleType,
    search.trim(),
    payerId,
    studentId,
    startsFrom,
    endsTo,
    status,
  ].some(Boolean);
  const groups = list.data ? groupContracts(list.data.rows) : undefined;
  if (list.data && groups && groups.length > 0 && !list.isError) {
    return (
      <ContractGroups
        groups={groups}
        total={list.data.total}
        fetching={list.isFetching}
        filters={filters}
      />
    );
  }
  return (
    <DataTable<{ id: string; rows: ContractRow[] }>
      label={copyPt.monthlyContracts}
      columns={[
        {
          id: "student",
          header: copyPt.contractsStudentAndEnrollments,
          cell: (group) => <ContractGroup rows={group.rows} followUp={filters.followUp} />,
        },
      ]}
      state={contractListState({ groups, filtered, failed: list.isError })}
      errorTitle="Não foi possível carregar os contratos"
      empty={{
        title: copyPt.noContractRegistered,
        description: copyPt.createTheFirstContractToStart,
      }}
      onRetry={() => void list.refetch()}
      pagination={{
        page: filters.page,
        pageSize: PAGE_SIZE,
        onPageChange: filters.setPage,
        itemLabel: { singular: "aluno", plural: "alunos" },
        ...(list.data
          ? {
              pageCount: Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)),
              totalItems: list.data.total,
            }
          : { loading: true }),
      }}
    />
  );
}

type StudentContractGroup = { id: string; rows: ContractRow[] };

function groupContracts(rows: ContractRow[]): StudentContractGroup[] {
  const byStudent = new Map<string, ContractRow[]>();
  for (const row of rows) {
    const contracts = byStudent.get(row.student.id);
    if (contracts) contracts.push(row);
    else byStudent.set(row.student.id, [row]);
  }
  return Array.from(byStudent, ([id, contracts]) => ({ id, rows: contracts }));
}

function contractListState({
  groups,
  filtered,
  failed,
}: {
  groups: StudentContractGroup[] | undefined;
  filtered: boolean;
  failed: boolean;
}): DataTableState<StudentContractGroup> {
  if (failed) return { kind: "error" };
  if (groups === undefined) return { kind: "loading" };
  if (groups.length > 0) return { kind: "data", rows: groups };
  return { kind: filtered ? "noResults" : "empty" };
}

function ContractGroups({
  groups,
  total,
  fetching,
  filters,
}: {
  groups: StudentContractGroup[];
  total: number;
  fetching: boolean;
  filters: ContractFilters;
}): ReactElement {
  return (
    <TableContainer
      viewportBound
      aria-busy={fetching}
      footer={
        <TablePagination
          page={filters.page}
          pageSize={PAGE_SIZE}
          pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          totalItems={total}
          onPageChange={filters.setPage}
          itemLabel={{ singular: "aluno", plural: "alunos" }}
        />
      }
    >
      <div className={styles.list}>
        <div
          className={cn(
            styles.headings,
            tableHeadClassName(),
            "sticky top-0 z-10 border-b border-table-heading-border bg-table-heading",
          )}
        >
          <span>{copyPt.student}</span>
          <span>{copyPt.enrollment}</span>
          <span>{copyPt.class}</span>
          <span>{copyPt.tuitionPayments}</span>
          <span>{copyPt.contractsMissing}</span>
          <span className="sr-only">{copyPt.actions}</span>
        </div>
        {groups.map((group) => (
          <ContractGroup key={group.id} rows={group.rows} followUp={filters.followUp} />
        ))}
      </div>
    </TableContainer>
  );
}
