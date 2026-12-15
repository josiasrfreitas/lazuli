"use client";
import copyPt from "../../i18n/pt";
import { TableExportButton } from "~/components/table-export-button";
import { useEffect, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { BadgePercent, Cake, CircleCheck, GraduationCap, Plus, UsersRound } from "lucide-react";

import {
  Button,
  DataTablePage,
  TableFilters,
  type RemoteOptionsResult,
  type TableFilterField,
} from "@lazuli/ui";
import {
  STUDENT_FILTER_OPTION_SEARCH_MAX_LENGTH,
  studentPaginationPolicy,
  type StudentListOutput,
} from "@lazuli/validators";
import { tablePaginationPropsFor, type UrlPagination } from "~/lib/pagination";
import { TableSearch } from "~/components/table-search";
import { useAnimationPreviewDelay } from "~/lib/animation-preview";

import {
  useStudentFilterOptions,
  studentListInput,
  useSelectedStudentFilterOptions,
  useStudentsFilters,
  useStudentsList,
  type StudentsFilters,
  PENDING_REENROLLMENT_PARAM,
} from "./logic";
import { studentFilterOptionResult } from "./filter-options";
import { pendingLayout, studentPendingKindsFor, withoutFinanceColumn } from "./pending-columns";
import { useStaffAccess } from "~/lib/staff-access-context";
import { useIntakeAvailable } from "./new-student/intake-access";
import { StudentsTable } from "./students-table";
import { tableStateVm } from "./view-model";

const STUDENT_PREVIEW_DELAY_MS = 1600;
const NewStudentDialog = dynamic(
  () => import("./new-student/new-student-dialog").then((module) => module.NewStudentDialog),
  { loading: () => <p role="status">{copyPt.loadingStudentsRecord}</p> },
);

export type InitialStudentsData = {
  list?: { data: StudentListOutput; updatedAt: number };
  classOptions?: { data: Array<{ id: string; label: string }>; updatedAt: number };
};

export type StudentsFilterFieldsProps = {
  filters: StudentsFilters;
  /** Whether the profile sees contracts and receivables, and so the finance pendings. */
  finance: boolean;
  classOptions: { id: string; label: string }[];
  teacherOptions: { id: string; label: string }[];
  classSearch: string;
  teacherSearch: string;
  classResult: RemoteOptionsResult;
  teacherResult: RemoteOptionsResult;
  onClassSearchChange: (value: string) => void;
  onTeacherSearchChange: (value: string) => void;
};

function remoteFilterFields({
  filters,
  classOptions,
  teacherOptions,
  classSearch,
  teacherSearch,
  classResult,
  teacherResult,
  onClassSearchChange,
  onTeacherSearchChange,
}: StudentsFilterFieldsProps): TableFilterField[] {
  return [
    {
      id: "classes",
      label: copyPt.class,
      kind: "remote-options",
      icon: UsersRound,
      promoted: true,
      selected: filters.classIds,
      selectedOptions: classOptions,
      search: classSearch,
      searchMaxLength: STUDENT_FILTER_OPTION_SEARCH_MAX_LENGTH,
      result: classResult,
      onSearchChange: onClassSearchChange,
      onChange: (values) => filters.setFilters({ classIds: values.join(",") || null }),
      onClear: () => filters.setFilters({ classIds: null }),
    },
    {
      id: "teachers",
      label: copyPt.teacher,
      kind: "remote-options",
      icon: GraduationCap,
      selected: filters.teacherIds,
      selectedOptions: teacherOptions,
      search: teacherSearch,
      searchMaxLength: STUDENT_FILTER_OPTION_SEARCH_MAX_LENGTH,
      result: teacherResult,
      onSearchChange: onTeacherSearchChange,
      onChange: (values) => filters.setFilters({ teacherIds: values.join(",") || null }),
      onClear: () => filters.setFilters({ teacherIds: null }),
    },
  ];
}

const scheduleTypeOptions = [
  { id: "REGULAR", label: copyPt.regular },
  { id: "PERSONALIZED", label: "PPT" },
  { id: "VIP", label: "VIP" },
];

function registrationFilterFields(filters: StudentsFilters, finance: boolean): TableFilterField[] {
  const kinds = studentPendingKindsFor(finance);
  return [
    {
      id: "pending",
      label: copyPt.pendingItem,
      kind: "options",
      promoted: true,
      options: [
        { id: "class", label: copyPt.noClassDefined },
        { id: "contract", label: copyPt.noContract },
        { id: "documents", label: copyPt.incompleteRegistrationAttachments },
        { id: "health", label: copyPt.lowScoreOrUnderObservation },
        { id: "occurrences", label: copyPt.pendingIncidents },
        { id: "appointments", label: copyPt.unrecordedServices },
        { id: "semester", label: copyPt.classEntryToConfirm },
        { id: "nextClass", label: copyPt.noClassNextSemester },
        { id: "placement", label: copyPt.pendingPlacementTest },
        { id: "allocation", label: copyPt.waitingAllocation },
        { id: "materials", label: copyPt.nextBookToAcquire },
        { id: "renewals", label: copyPt.contractToBeRenewed },
        { id: "overdue", label: copyPt.overdueInstallments2 },
      ].filter((option) => kinds.some((kind) => kind === option.id)),
      selected: filters.pending,
      match: {
        value: filters.pendingMatch,
        onChange: (value) => filters.setFilters({ pendingMatch: value }),
      },
      // The match mode only exists for two or more pendings; dropping below resets it.
      onChange: (ids) =>
        filters.setFilters({
          pending: ids.join(",") || null,
          ...(ids.length > 1 ? {} : { pendingMatch: null }),
        }),
      onClear: () => filters.setFilters({ pending: null, pendingMatch: null }),
    },
    {
      id: "reenrollment",
      label: copyPt.reEnrollment,
      kind: "options",
      options: [{ id: PENDING_REENROLLMENT_PARAM, label: copyPt.blocksPendingAnswer }],
      selected: filters.pendingReenrollment ? [PENDING_REENROLLMENT_PARAM] : [],
      onChange: (ids) => filters.setFilters({ reenrollment: ids.at(-1) ?? null }),
      onClear: () => filters.setFilters({ reenrollment: null }),
    },
    {
      id: "scheduleType",
      label: copyPt.format2,
      kind: "options",
      options: scheduleTypeOptions,
      selected: filters.scheduleType ? [filters.scheduleType] : [],
      onChange: (ids) => filters.setFilters({ scheduleType: ids.at(-1) ?? null }),
      onClear: () => filters.setFilters({ scheduleType: null }),
    },
  ];
}

function scholarshipFilter(filters: StudentsFilters): TableFilterField {
  return {
    id: "scholarship",
    label: copyPt.scholarship,
    kind: "options",
    icon: BadgePercent,
    options: [
      { id: "scholarship", label: copyPt.scholarshipRecipient },
      { id: "regular", label: copyPt.noScholarship },
    ],
    selected: filters.scholarship,
    onChange: (values) => filters.setFilters({ scholarship: values.join(",") || null }),
    onClear: () => filters.setFilters({ scholarship: null }),
  };
}

export function studentFilterFields(props: StudentsFilterFieldsProps): TableFilterField[] {
  const { filters } = props;
  return [
    {
      id: "situations",
      label: copyPt.status,
      kind: "options",
      icon: CircleCheck,
      promoted: true,
      options: [
        { id: "intake", label: "Onboarding" },
        { id: "active", label: copyPt.active },
        { id: "inactive", label: copyPt.inactive },
        { id: "suspended", label: copyPt.onHold2 },
        { id: "completed", label: copyPt.completed },
        { id: "dropped", label: copyPt.withdrawn2 },
      ],
      selected: filters.situations,
      onChange: (values) => filters.setFilters({ situations: values.join(",") || null }),
      onClear: () => filters.setFilters({ situations: null }),
    },
    ...registrationFilterFields(filters, props.finance),
    ...(props.finance ? [scholarshipFilter(filters)] : []),
    {
      id: "ageRanges",
      label: copyPt.ageRange,
      kind: "options",
      icon: Cake,
      options: [
        { id: "under13", label: copyPt.upTo12Years },
        { id: "teen", label: copyPt.value13To17Years },
        { id: "adult", label: copyPt.value18YearsOrMore },
      ],
      selected: filters.ageRanges,
      onChange: (values) => filters.setFilters({ ageRanges: values.join(",") || null }),
      onClear: () => filters.setFilters({ ageRanges: null }),
    },
    ...remoteFilterFields(props),
    {
      id: "registered",
      label: copyPt.signupDate,
      kind: "period",
      from: filters.registeredFrom,
      to: filters.registeredTo,
      onChange: (from, to) => {
        if (from && to && from > to) {
          if (from === filters.registeredFrom) from = "";
          else to = "";
        }
        filters.setFilters({ registeredFrom: from || null, registeredTo: to || null });
      },
      onClear: () => filters.setFilters({ registeredFrom: null, registeredTo: null }),
    },
  ];
}

function SearchField({ filters }: { filters: StudentsFilters }): ReactElement {
  return (
    <div className="w-full sm:w-80">
      <TableSearch
        label={copyPt.searchStudents}
        placeholder={copyPt.searchByNameClassOrTeacher}
        value={filters.search}
        onCommit={filters.setSearch}
      />
    </div>
  );
}

export function StudentsControls({
  filters,
  fields,
  onNewStudent,
}: {
  filters: StudentsFilters;
  fields: TableFilterField[];
  /** Absent for a profile that may not run the intake. */
  onNewStudent: (() => void) | undefined;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SearchField filters={filters} />
      <TableFilters
        fields={fields}
        onClearAll={() =>
          filters.setFilters({
            pending: null,
            pendingMatch: null,
            situations: null,
            scheduleType: null,
            scholarship: null,
            ageRanges: null,
            classIds: null,
            teacherIds: null,
            registeredFrom: null,
            registeredTo: null,
            reenrollment: null,
          })
        }
      />
      <TableExportButton
        source={{ listing: "Alunos", filters: studentListInput(filters) }}
        fields={fields}
        search={filters.search}
      />
      {onNewStudent && (
        <Button onClick={onNewStudent} size="sm">
          <Plus aria-hidden="true" className="size-4" />
          {copyPt.newStudent}
        </Button>
      )}
    </div>
  );
}

function paginationFor(filters: ReturnType<typeof useStudentsFilters>): UrlPagination {
  return {
    page: filters.page,
    pageSize: filters.pageSize,
    pageSizeOptions: studentPaginationPolicy.pageSizeOptions,
    setPage: filters.setPage,
    setPageSize: filters.setPageSize,
  };
}

function useStudentFilterFields(
  filters: ReturnType<typeof useStudentsFilters>,
  initialClassOptions?: InitialStudentsData["classOptions"],
): TableFilterField[] {
  const finance = useStaffAccess().can("contracts-receivables");
  const [classSearch, setClassSearch] = useState("");
  const [teacherSearch, setTeacherSearch] = useState("");
  const classes = useStudentFilterOptions("class", {
    search: classSearch,
    initial: initialClassOptions,
  });
  const teachers = useStudentFilterOptions("teacher", { search: teacherSearch });
  const selectedClasses = useSelectedStudentFilterOptions("class", filters.classIds);
  const selectedTeachers = useSelectedStudentFilterOptions("teacher", filters.teacherIds);
  return studentFilterFields({
    filters,
    finance,
    classOptions: (selectedClasses.data ?? []).filter((option) =>
      filters.classIds.includes(option.id),
    ),
    teacherOptions: (selectedTeachers.data ?? []).filter((option) =>
      filters.teacherIds.includes(option.id),
    ),
    classSearch,
    teacherSearch,
    classResult: studentFilterOptionResult(classSearch, { ...classes, preload: true }),
    teacherResult: studentFilterOptionResult(teacherSearch, teachers),
    onClassSearchChange: setClassSearch,
    onTeacherSearchChange: setTeacherSearch,
  });
}

function hasStudentFilters(filters: ReturnType<typeof useStudentsFilters>): boolean {
  return Boolean(
    filters.search ||
    [filters.pending, filters.situations].some((values) => values.length > 0) ||
    filters.scheduleType ||
    filters.scholarship.length > 0 ||
    filters.ageRanges.length > 0 ||
    filters.classIds.length > 0 ||
    filters.teacherIds.length > 0 ||
    filters.registeredFrom ||
    filters.registeredTo ||
    filters.pendingReenrollment,
  );
}

function studentTableState({
  filters,
  students,
  ready,
}: {
  filters: ReturnType<typeof useStudentsFilters>;
  students: ReturnType<typeof useStudentsList>;
  ready: boolean;
}): ReturnType<typeof tableStateVm> {
  return tableStateVm({
    rows: ready ? students.data?.rows : undefined,
    isError: students.error !== null,
    filtered: hasStudentFilters(filters),
  });
}

/** The first page of the unfiltered list, the one the server renders ahead of time. */
function isDefaultList(filters: ReturnType<typeof useStudentsFilters>): boolean {
  return (
    filters.page === 1 &&
    filters.pageSize === studentPaginationPolicy.defaultPageSize &&
    !hasStudentFilters(filters)
  );
}

export function StudentsPage({ initial }: { initial?: InitialStudentsData }): ReactElement {
  const previewReady = useAnimationPreviewDelay(STUDENT_PREVIEW_DELAY_MS);
  const filters = useStudentsFilters();
  const openStudent = useOpenStudent();
  const students = useStudentsList(filters, isDefaultList(filters) ? initial?.list : undefined);
  const fields = useStudentFilterFields(filters, initial?.classOptions);
  const [creating, setCreating] = useState(false);
  const [resuming, setResuming] = useState<string | null>(null);
  const pagination = paginationFor(filters);
  const intake = useIntakeAvailable();
  const startCreating = (): void => setCreating(true);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (
        !intake ||
        event.key.toLowerCase() !== "n" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (creating || resuming) return;
      event.preventDefault();
      setCreating(true);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [creating, resuming, intake]);

  return (
    <>
      <DataTablePage
        controls={
          <StudentsControls
            filters={filters}
            fields={fields}
            onNewStudent={intake ? startCreating : undefined}
          />
        }
        title={copyPt.students}
      >
        <StudentsTableSection
          filters={filters}
          students={students}
          previewReady={previewReady}
          pagination={pagination}
          onOpenStudent={openStudent}
          onContinue={intake ? setResuming : undefined}
        />
      </DataTablePage>
      {(creating || Boolean(resuming)) && (
        <NewStudentDialog
          onCreated={(id) => {
            setCreating(false);
            if (resuming) {
              setResuming(null);
              void students.refetch();
            } else openStudent(id);
          }}
          existingStudentId={resuming ?? undefined}
          onOpenChange={(open) => {
            if (!open) {
              setCreating(false);
              setResuming(null);
            }
          }}
          open
        />
      )}
    </>
  );
}

function useOpenStudent(): (id: string) => void {
  const router = useRouter();
  const searchParams = useSearchParams();
  return (id: string): void => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("aluno");
    const back = params.size > 0 ? `/alunos?${params.toString()}` : "/alunos";
    router.push(`/alunos/${id}?voltar=${encodeURIComponent(back)}`);
  };
}

/**
 * True while the rows on screen were fetched for a different column layout:
 * a pending filter change keeps the previous page as placeholder data, but its
 * rows lack the new pending facts, so the table shows the new skeleton instead.
 */
function useStaleLayout(students: ReturnType<typeof useStudentsList>, key: string): boolean {
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const fresh = students.data !== undefined && !students.isPlaceholderData;
  useEffect(() => {
    if (fresh) setSettledKey(key);
  }, [fresh, key]);
  return students.isPlaceholderData && settledKey !== null && settledKey !== key;
}

const MIN_SKELETON_ROWS = 3;

function StudentsTableSection({
  filters,
  students,
  previewReady,
  pagination,
  onOpenStudent,
  onContinue,
}: {
  filters: ReturnType<typeof useStudentsFilters>;
  students: ReturnType<typeof useStudentsList>;
  previewReady: boolean;
  pagination: ReturnType<typeof paginationFor>;
  onOpenStudent: (id: string) => void;
  onContinue: ((id: string) => void) | undefined;
}): ReactElement {
  const finance = useStaffAccess().can("contracts-receivables");
  const selected = pendingLayout(filters.pending, filters.pendingMatch);
  const layout = finance ? selected : withoutFinanceColumn(selected);
  const stale = useStaleLayout(students, layout.key);
  const ready = previewReady && !stale;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1">
        <StudentsTable
          kinds={filters.pending}
          layout={layout}
          onRetry={() => void students.refetch()}
          onOpenRow={onOpenStudent}
          onContinue={onContinue}
          {...(students.data
            ? { skeletonRows: Math.max(students.data.rows.length, MIN_SKELETON_ROWS) }
            : {})}
          state={studentTableState({ filters, students, ready })}
          pagination={tablePaginationPropsFor(pagination, ready ? students.data : undefined)}
        />
      </div>
    </div>
  );
}
