"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import type { DataTableColumn, DataTableState } from "@lazuli/ui";
import { Plus } from "lucide-react";
import {
  Button,
  DataTable,
  DataTablePage,
  TableFilters,
  type TableFilterField,
  Dialog,
  DialogPortal,
  DialogBackdrop,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@lazuli/ui";
import { studentPaginationPolicy } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { useUrlPagination, tablePaginationPropsFor } from "~/lib/pagination";
import { TeacherDialog } from "./teacher-dialog";
import { TeacherStatus } from "./teacher-status";
import { AREA_LABELS } from "./employee-labels";
import { TableSearch } from "~/components/table-search";

export function EmployeesPage(): ReactElement {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const pagination = useUrlPagination(studentPaginationPolicy);
  const { areas, profile, fields, clearFilters } = useEmployeeFilters(() => pagination.setPage(1));
  const query = trpc.employees.list.useQuery({
    search,
    areas,
    hasTeacherProfile: profile.length > 0 ? profile[0] === "with" : undefined,
    page: pagination.page,
    pageSize: pagination.pageSize,
  });
  const data = query.data;
  return (
    <>
      <DataTablePage
        title={copyPt.staff}
        summary={data ? formatMessage(copyPt.formatStaffMembers, data.total) : undefined}
        controls={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-56">
              <TableSearch
                name="employee-search"
                label={copyPt.searchStaffMember}
                placeholder={copyPt.searchByName}
                value={search}
                onCommit={(value) => {
                  setSearch(value);
                  pagination.setPage(1);
                }}
              />
            </div>
            <TableFilters fields={fields} onClearAll={clearFilters} />
            <Button size="compact-responsive" onClick={() => setSelected("new")}>
              <Plus />
              {copyPt.newStaffMember}
            </Button>
          </div>
        }
      >
        <DataTable
          errorTitle="Não foi possível carregar os colaboradores"
          label={copyPt.staff}
          columns={employeeColumns({ setSelected, today: data?.today ?? "" })}
          onRowClick={(row) => setSelected(row.id)}
          state={employeeState({
            data,
            filtered: Boolean(search || areas.length > 0 || profile.length > 0),
            isError: query.isError,
          })}
          empty={{
            title: copyPt.noRegisteredStaffMember,
            description: copyPt.listTheFirstPersonOnTheTeam,
          }}
          onRetry={() => void query.refetch()}
          pagination={{
            ...tablePaginationPropsFor(pagination, data),
            itemLabel: { singular: "colaborador", plural: "colaboradores" },
          }}
        />
      </DataTablePage>
      {selected === "new" && <TeacherDialog onClose={() => setSelected(null)} />}
      {selected && selected !== "new" && (
        <EditEmployee key={selected} id={selected} close={() => setSelected(null)} />
      )}
    </>
  );
}
type EmployeeList = RouterOutputs["employees"]["list"];
type EmployeeRow = EmployeeList["rows"][number];
function employeeState({
  data,
  filtered,
  isError,
}: {
  data: EmployeeList | undefined;
  filtered: boolean;
  isError: boolean;
}): DataTableState<EmployeeRow> {
  if (isError) return { kind: "error" };
  if (!data) return { kind: "loading" };
  if (data.rows.length > 0) return { kind: "data", rows: data.rows };
  return { kind: filtered ? "noResults" : "empty" };
}
function employeeColumns({
  setSelected,
  today,
}: {
  setSelected: (id: string) => void;
  today: string;
}): DataTableColumn<EmployeeRow>[] {
  return [
    {
      id: "name",
      header: copyPt.name,
      width: "wide",
      cell: (row) => (
        <button
          type="button"
          className="text-left font-medium hover:underline"
          onClick={() => setSelected(row.id)}
        >
          {row.name}
        </button>
      ),
    },
    {
      id: "area",
      header: copyPt.area,
      cell: (row) =>
        row.employeeProfile?.area ? AREA_LABELS[row.employeeProfile.area] : copyPt.filling,
    },
    {
      id: "job",
      header: copyPt.jobTitle,
      cell: (row) => row.employeeProfile?.jobTitle || copyPt.filling,
    },
    { id: "email", header: copyPt.email, width: "wide", cell: (row) => row.email },
    {
      id: "teaches",
      header: copyPt.teaching,
      cell: (row) =>
        row.teacherProfile && !row.teacherProfile.deletedAt ? (
          <TeacherStatus departure={row.teacherProfile.departureDate} today={today} />
        ) : (
          copyPt.noProfile
        ),
    },
  ];
}
function EditEmployee({ id, close }: { id: string; close: () => void }): ReactElement {
  const query = trpc.employees.byId.useQuery({ id });
  if (query.data) return <TeacherDialog teacher={query.data} onClose={close} />;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copyPt.membershipOfTheEmployee}</DialogTitle>
            <DialogDescription role="status">
              {query.error ? query.error.message : copyPt.openingARecord}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={close}>
              {copyPt.close}
            </Button>
            {query.error && (
              <Button onClick={() => void query.refetch()}>{copyPt.tryAgain2}</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

type EmployeeFilters = {
  areas: (keyof typeof AREA_LABELS)[];
  profile: string[];
  fields: TableFilterField[];
  clearFilters: () => void;
};
function useEmployeeFilters(resetPage: () => void): EmployeeFilters {
  const [areas, setAreas] = useState<(keyof typeof AREA_LABELS)[]>([]);
  const [profile, setProfile] = useState<string[]>([]);
  const fields: TableFilterField[] = [
    {
      id: "area",
      label: copyPt.area,
      kind: "options",
      options: Object.entries(AREA_LABELS).map(([id, label]) => ({ id, label })),
      selected: areas,
      onChange: (values) => {
        setAreas(
          values.filter((value): value is keyof typeof AREA_LABELS =>
            Object.hasOwn(AREA_LABELS, value),
          ),
        );
        resetPage();
      },
      onClear: () => {
        setAreas([]);
        resetPage();
      },
    },
    {
      id: "profile",
      label: copyPt.teacherProfile,
      kind: "options",
      selectionMode: "single",
      options: [
        { id: "with", label: copyPt.withATeachingProfile },
        { id: "without", label: copyPt.noTeacherProfile },
      ],
      selected: profile,
      onChange: (values) => {
        setProfile(values);
        resetPage();
      },
      onClear: () => {
        setProfile([]);
        resetPage();
      },
    },
  ];

  function clearFilters(): void {
    setAreas([]);
    setProfile([]);
    resetPage();
  }
  return { areas, profile, fields, clearFilters };
}
