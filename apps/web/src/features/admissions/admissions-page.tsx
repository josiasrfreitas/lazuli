"use client";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { TableSearch } from "~/components/table-search";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryStates } from "nuqs";
import { Plus } from "lucide-react";
import {
  Button,
  DataTable,
  DataTablePage,
  TableFilters,
  type TableFilterField,
  type DataTableState,
} from "@lazuli/ui";
import { studentPaginationPolicy } from "@lazuli/validators";
import { trpc, type QueryResult } from "~/lib/trpc";
import { tablePaginationPropsFor, useUrlPagination } from "~/lib/pagination";
import { LeadCaptureDialog } from "./lead-capture-dialog";
import { admissionColumns } from "./admission-columns";
import type { CandidateRow } from "./labels";
import { leadFilterFields, leadFilterInput, NO_LEAD_FILTERS } from "./lead-filter-fields";

type CandidateQuery = QueryResult<RouterOutputs["admissions"]["list"]>;
export function AdmissionsPage(): ReactElement {
  const [params, setParams] = useQueryStates({
    interesse: parseAsString.withDefault("ALL"),
    busca: parseAsString.withDefault(""),
    situacao: parseAsString.withDefault("WAITING"),
    origem: parseAsString.withDefault("ALL"),
    fila: parseAsString.withDefault("ALL"),
    estagio: parseAsString.withDefault("ALL"),
    desde: parseAsString.withDefault(""),
  });
  const pagination = useUrlPagination(studentPaginationPolicy);
  const input = {
    ...leadFilterInput(params),
    search: params.busca,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
  const query = trpc.admissions.list.useQuery(input);
  const [creating, setCreating] = useState(false);
  const stages = trpc.admissions.stages.useQuery();
  const fields = leadFilterFields(params, {
    stages: stages.data ?? [],
    change: (values) => {
      void setParams(values);
      pagination.setPage(1);
    },
  });
  return (
    <>
      <AdmissionsView
        query={query}
        pagination={pagination}
        filtered={
          Boolean(params.busca) ||
          params.interesse !== "ALL" ||
          params.situacao !== "ALL" ||
          params.origem !== "ALL" ||
          params.fila !== "ALL" ||
          params.estagio !== "ALL" ||
          params.desde !== ""
        }
        controls={
          <div className="flex flex-wrap items-center gap-2">
            <TableExportButton
              source={{ listing: "Leads", filters: input }}
              fields={fields}
              search={params.busca}
            />
            <AdmissionControls
              search={params.busca}
              fields={fields}
              onClear={() => {
                void setParams(NO_LEAD_FILTERS);
                pagination.setPage(1);
              }}
              onCreate={() => setCreating(true)}
              onSearch={(busca) => {
                void setParams({ busca });
                pagination.setPage(1);
              }}
            />
          </div>
        }
      />
      {creating && <LeadCaptureDialog onClose={() => setCreating(false)} />}
    </>
  );
}
function AdmissionsView({
  query,
  pagination,
  filtered,
  controls,
}: {
  query: CandidateQuery;
  pagination: ReturnType<typeof useUrlPagination>;
  filtered: boolean;
  controls: ReactElement;
}): ReactElement {
  return (
    <DataTablePage
      title={copyPt.leads}
      summary={
        query.data
          ? `${query.data.total} ${query.data.total === 1 ? "pessoa" : "pessoas"}`
          : undefined
      }
      controls={controls}
    >
      <AdmissionsTableContent {...{ query, pagination, filtered }} />
    </DataTablePage>
  );
}
function AdmissionsTableContent({
  query,
  pagination,
  filtered,
}: {
  query: CandidateQuery;
  pagination: ReturnType<typeof useUrlPagination>;
  filtered: boolean;
}): ReactElement {
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <AdmissionsTable query={query} pagination={pagination} filtered={filtered} />
    </div>
  );
}
function AdmissionControls({
  search,
  onSearch,
  onCreate,
  fields,
  onClear,
}: {
  search: string;
  onSearch: (search: string) => void;
  onCreate: () => void;
  fields: TableFilterField[];
  onClear: () => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-full sm:w-56">
        <TableSearch
          name="candidate-search"
          label={copyPt.searchLead}
          placeholder={copyPt.namePhoneOrEmail}
          value={search}
          onCommit={onSearch}
        />
      </div>
      <TableFilters fields={fields} onClearAll={onClear} />
      <Button size="compact-responsive" onClick={onCreate}>
        <Plus />
        {copyPt.newLead}
      </Button>
    </div>
  );
}
function tableState(query: CandidateQuery, filtered: boolean): DataTableState<CandidateRow> {
  if (query.isError) return { kind: "error" };
  if (!query.data) return { kind: "loading" };
  if (query.data.rows.length > 0) return { kind: "data", rows: query.data.rows };
  return { kind: filtered ? "noResults" : "empty" };
}
function AdmissionsTable({
  query,
  pagination,
  filtered,
}: {
  query: CandidateQuery;
  pagination: ReturnType<typeof useUrlPagination>;
  filtered: boolean;
}): ReactElement {
  const router = useRouter();
  return (
    <div className="min-h-0 flex-1">
      <DataTable
        label={copyPt.leads}
        columns={admissionColumns}
        state={tableState(query, filtered)}
        updating={query.isFetching}
        onRowClick={(row) => router.push(`/interessados/${row.id}`)}
        onRetry={() => void query.refetch()}
        empty={{
          title: copyPt.theNextStudentStartsHere,
          description: copyPt.registerLeadScheduleTrialProceedStudentsRegistration,
        }}
        errorTitle="Não foi possível carregar os leads"
        pagination={{
          ...tablePaginationPropsFor(pagination, query.data),
          itemLabel: { singular: "lead", plural: "leads" },
        }}
      />
    </div>
  );
}
