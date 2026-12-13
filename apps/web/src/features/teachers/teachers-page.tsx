"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { TableSearch } from "~/components/table-search";
import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import { type UrlPagination, useUrlPagination } from "~/lib/pagination";
import { type ReactElement, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { DataTablePage, TableFilters, type TableFilterField } from "@lazuli/ui";
import { studentPaginationPolicy } from "@lazuli/validators";
import { trpc, type QueryResult } from "~/lib/trpc";
import { TeacherTable } from "./teacher-table";
import { TeacherCoverage } from "./teacher-coverage";

const activity = ["all", "active", "scheduled", "departed"] as const;
const access = ["all", "enabled", "disabled"] as const;
export function TeachersPage(): ReactElement {
  const filters = useTeacherFilters();
  const { params, setParams, pagination, fields, filtered } = filters;
  const router = useRouter();
  const utils = trpc.useUtils();
  const [opening, startNavigation] = useTransition();
  const searchParams = useSearchParams();
  const query = useTeacherListQuery(filters);
  const href = (id: string): string =>
    `/professores/${id}?voltar=${encodeURIComponent(`/professores?${searchParams.toString()}`)}`;

  function openTeacher(id: string): void {
    const row = query.data?.rows.find((teacher) => teacher.id === id);
    if (row && query.data && !utils.teachers.profile.getData({ id })) {
      utils.teachers.profile.setData(
        { id },
        { ...row, today: query.data.today },
        { updatedAt: query.isStale ? 0 : query.dataUpdatedAt },
      );
    }
    void utils.teachers.profile.prefetch({ id });
    void utils.teachers.metrics.prefetch({ id }, { staleTime: 60_000 });
    startNavigation(() => router.push(href(id)));
  }

  return (
    <DataTablePage
      title={copyPt.teachers}
      summary={
        <span role="status">
          {opening
            ? copyPt.openingUpTheTeachersFile
            : query.data && formatMessage(copyPt.formatTeachers, query.data.total)}
        </span>
      }
      controls={
        <TeacherListControls
          params={params}
          setParams={setParams}
          pagination={pagination}
          fields={fields}
        />
      }
    >
      <TeacherListResults
        queryData={query.data}
        queryIsError={query.isError}
        queryIsFetching={query.isFetching}
        filtered={filtered}
        pagination={pagination}
        href={href}
        onOpen={openTeacher}
        queryRefetch={() => void query.refetch()}
      />
    </DataTablePage>
  );
}

type TeacherListControlsProps = {
  params: {
    busca: string;
    atuacao: "all" | "active" | "scheduled" | "departed";
    acesso: "all" | "enabled" | "disabled";
  };
  setParams: (
    value: Partial<{
      busca: string;
      atuacao: "all" | "active" | "scheduled" | "departed";
      acesso: "all" | "enabled" | "disabled";
    }>,
  ) => Promise<URLSearchParams>;
  pagination: UrlPagination;
  fields: TableFilterField[];
};
function TeacherListControls(props: TeacherListControlsProps): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-full sm:w-56">
        <TableSearch
          name="teacher-search"
          label={copyPt.searchTeachers}
          placeholder={copyPt.searchByName}
          value={props.params.busca}
          onCommit={(busca) => {
            void props.setParams({ busca });
            props.pagination.setPage(1);
          }}
        />
      </div>
      <TableFilters
        fields={props.fields}
        onClearAll={() => {
          void props.setParams({ atuacao: "all", acesso: "all" });
          props.pagination.setPage(1);
        }}
      />
      <TableExportButton
        source={{ listing: "Docentes", filters: teacherInput(props) }}
        fields={props.fields}
        search={props.params.busca}
      />
      <TeacherCoverage back="/professores" />
    </div>
  );
}

type TeacherFilterContext = Pick<TeacherListControlsProps, "params" | "setParams" | "pagination">;
function activityField({ params, setParams, pagination }: TeacherFilterContext): TableFilterField {
  return {
    id: "activity",
    kind: "options",
    label: copyPt.assignment,
    promoted: true,
    options: [
      { id: "active", label: copyPt.activeFeminine },
      { id: "scheduled", label: copyPt.scheduledOutput },
      { id: "departed", label: copyPt.inactiveFeminine },
    ],
    selected: params.atuacao === "all" ? [] : [params.atuacao],
    onClear: () => {
      void setParams({ atuacao: "all" });
      pagination.setPage(1);
    },
    onChange: (values) => {
      const last = values.at(-1);
      void setParams({
        atuacao: last === "active" || last === "scheduled" || last === "departed" ? last : "all",
      });
      pagination.setPage(1);
    },
  };
}
function accessField({ params, setParams, pagination }: TeacherFilterContext): TableFilterField {
  return {
    id: "access",
    kind: "options",
    label: copyPt.access,
    promoted: true,
    options: [
      { id: "enabled", label: copyPt.enabled },
      { id: "disabled", label: copyPt.unenabled },
    ],
    selected: params.acesso === "all" ? [] : [params.acesso],
    onClear: () => {
      void setParams({ acesso: "all" });
      pagination.setPage(1);
    },
    onChange: (values) => {
      const last = values.at(-1);
      void setParams({ acesso: last === "enabled" || last === "disabled" ? last : "all" });
      pagination.setPage(1);
    },
  };
}

type TeacherListResultsProps = {
  queryData: RouterOutputs["teachers"]["list"] | undefined;
  queryIsError: boolean;
  queryIsFetching: boolean;
  filtered: boolean;
  pagination: UrlPagination;
  href: (id: string) => string;
  onOpen: (id: string) => void;
  queryRefetch: () => void;
};
function TeacherListResults(props: TeacherListResultsProps): ReactElement {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="min-h-0 flex-1">
        <TeacherTable
          data={props.queryData}
          isError={props.queryIsError}
          isFetching={props.queryIsFetching}
          filtered={props.filtered}
          pagination={props.pagination}
          href={props.href}
          onOpen={props.onOpen}
          onRetry={() => void props.queryRefetch()}
        />
      </div>
    </div>
  );
}

type TeacherFilters = Pick<
  TeacherListControlsProps,
  "params" | "setParams" | "pagination" | "fields"
> & { filtered: boolean };
function useTeacherFilters(): TeacherFilters {
  const [params, setParams] = useQueryStates({
    busca: parseAsString.withDefault(""),
    atuacao: parseAsStringLiteral(activity).withDefault("all"),
    acesso: parseAsStringLiteral(access).withDefault("all"),
  });
  const pagination = useUrlPagination(studentPaginationPolicy);
  const fields = [
    activityField({ params, setParams, pagination }),
    accessField({ params, setParams, pagination }),
  ];
  const filtered = Boolean(params.busca || params.atuacao !== "all" || params.acesso !== "all");
  return { params, setParams, pagination, fields, filtered };
}
function teacherInput({
  params,
  pagination,
}: Pick<TeacherFilters, "params" | "pagination">): RouterInputs["teachers"]["list"] {
  return {
    search: params.busca,
    active: params.atuacao,
    access: params.acesso,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}
function useTeacherListQuery(
  filters: TeacherFilters,
): QueryResult<RouterOutputs["teachers"]["list"]> {
  return trpc.teachers.list.useQuery(teacherInput(filters));
}
