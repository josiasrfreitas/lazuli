"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { parseAsString, useQueryStates } from "nuqs";
import type { RouterOutputs } from "@lazuli/api";
import { DataTable, DataTablePage, type DataTableColumn, type DataTableState } from "@lazuli/ui";
import { studentPaginationPolicy } from "@lazuli/validators";
import { TableSearch } from "~/components/table-search";
import { tablePaginationPropsFor, useUrlPagination } from "~/lib/pagination";
import { trpc } from "~/lib/trpc";
import { formatClassScheduleTime } from "../classes/labels";
import { TeacherCoverage } from "./teacher-coverage";

type Directory = RouterOutputs["teachers"]["directory"];
type DirectoryRow = Directory["rows"][number];

/**
 * The teacher list for a profile without the teacher record: who teaches, their current classes
 * and the schedule of each. No registration data, metric, file or link to the record.
 */
export function TeacherDirectoryPage(): ReactElement {
  const [params, setParams] = useQueryStates({ busca: parseAsString.withDefault("") });
  const pagination = useUrlPagination(studentPaginationPolicy);
  const query = trpc.teachers.directory.useQuery({
    search: params.busca,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  return (
    <DataTablePage
      title={copyPt.teachers}
      summary={
        <span role="status">
          {query.data && formatMessage(copyPt.formatTeachers, query.data.total)}
        </span>
      }
      controls={
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-56">
            <TableSearch
              name="teacher-search"
              label={copyPt.searchTeachers}
              placeholder={copyPt.searchByName}
              value={params.busca}
              onCommit={(busca) => {
                void setParams({ busca });
                pagination.setPage(1);
              }}
            />
          </div>
          <TeacherCoverage back="/professores" />
        </div>
      }
    >
      <DataTable
        label={copyPt.teachers}
        loadingRows={pagination.pageSize}
        columns={DIRECTORY_COLUMNS}
        state={directoryState(query.data, {
          isError: query.isError,
          filtered: Boolean(params.busca),
        })}
        onRetry={() => void query.refetch()}
        updating={query.isFetching}
        errorTitle={copyPt.couldNotLoadTeachers}
        empty={{
          title: copyPt.noRegisteredTeacher,
          description: copyPt.teachersAppearHereOnceTheAdministrationRegistersThem,
        }}
        pagination={{
          ...tablePaginationPropsFor(pagination, query.data),
          itemLabel: { singular: "docente", plural: "docentes" },
        }}
      />
    </DataTablePage>
  );
}

const DIRECTORY_COLUMNS: DataTableColumn<DirectoryRow>[] = [
  {
    id: "name",
    header: copyPt.teacher,
    width: "medium",
    cell: (row) => (
      <span title={row.name} className="block truncate font-medium">
        {row.name}
      </span>
    ),
  },
  {
    id: "classes",
    header: copyPt.currentClasses,
    width: "wide",
    cell: (row) => <DirectoryClasses row={row} />,
  },
];

function DirectoryClasses({ row }: { row: DirectoryRow }): ReactElement {
  if (row.classes.length === 0)
    return <span className="text-muted-foreground">{copyPt.noCurrentClass}</span>;
  return (
    <ul className="grid gap-1">
      {row.classes.map((group) => (
        <li key={group.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <Link
            href={`/turmas/${group.id}?voltar=${encodeURIComponent("/professores")}`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {group.name}
          </Link>
          <span className="text-caption text-muted-foreground">
            {formatClassScheduleTime(group.scheduleSlots)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function directoryState(
  data: Directory | undefined,
  { isError, filtered }: { isError: boolean; filtered: boolean },
): DataTableState<DirectoryRow> {
  if (isError) return { kind: "error" };
  if (!data) return { kind: "loading" };
  if (data.rows.length > 0) return { kind: "data", rows: data.rows };
  return { kind: filtered ? "noResults" : "empty" };
}
