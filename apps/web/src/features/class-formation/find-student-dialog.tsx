"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { FormationProgress } from "./progress";
import { useState, type JSX as ReactJSX } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, Input } from "@lazuli/ui";
import { trpc, type QueryResult } from "~/lib/trpc";
import { TaskDialog } from "~/features/shared/task-form";
import type { OrganizationBoard } from "./shared";
import styles from "./forms.module.css";
const STUDENT_PAGE_SIZE = 25;
type StudentsQuery = QueryResult<RouterOutputs["semesterOrganization"]["students"]>;

export function FindStudent({
  board,
  onClose,
  onChoose,
}: {
  board: OrganizationBoard;
  onClose: () => void;
  onChoose: (studentId: string) => void;
}): ReactJSX.Element {
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const query = trpc.semesterOrganization.students.useQuery({
    semesterId: board.semester.id,
    search,
    page,
    unassigned: true,
  });
  return (
    <TaskDialog
      compactHeader
      actionSize="sm"
      title={copyPt.includeStudentInTheOrganization}
      description={formatMessage(
        copyPt.formatRegisteredStudentsWithoutAProposalIn,
        board.semester.name,
      )}
      formId="organization-find"
      firstField="organization-student-search"
      submitLabel="Concluir"
      pending={false}
      onClose={onClose}
      error={query.error?.message}
    >
      <form
        id="organization-find"
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <StudentSearchField search={search} setSearch={setSearch} setPage={setPage} />
        <StudentSearchResults query={query} onChoose={onChoose} />
        <StudentSearchPagination query={query} page={page} setPage={setPage} />
      </form>
    </TaskDialog>
  );
}

function StudentSearchField({
  search,
  setSearch,
  setPage,
}: {
  search: string;
  setSearch: (value: string) => void;
  setPage: (value: number) => void;
}): ReactJSX.Element {
  return (
    <Input
      id="organization-student-search"
      size="sm"
      placeholder={copyPt.searchByName}
      value={search}
      onChange={(event) => {
        setSearch(event.target.value);
        setPage(1);
      }}
      aria-label={copyPt.searchStudents}
    />
  );
}

function StudentSearchResults({
  query,
  onChoose,
}: {
  query: StudentsQuery;
  onChoose: (studentId: string) => void;
}): ReactJSX.Element {
  return (
    <div className="min-h-48 max-h-80 overflow-auto" aria-busy={query.isFetching}>
      {query.isPending ? (
        <FormationProgress label={copyPt.searchingForStudents} />
      ) : (
        query.data?.rows.map((student) => (
          <button
            type="button"
            className="lz-arrive flex w-full cursor-pointer items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 text-left outline-none transition-colors duration-fast hover:bg-accent focus-visible:shadow-focus motion-reduce:transition-none"
            key={student.id}
            onClick={() => onChoose(student.id)}
          >
            <span className="grid min-w-0 gap-0.5">
              <strong className="truncate text-caption font-semibold" translate="no">
                {student.name}
              </strong>
              <span className={styles.small}>
                {student.current
                  .map((current) =>
                    current.scheduleType === "PERSONALIZED"
                      ? `${current.className} · ${current.stageCode}`
                      : current.className,
                  )
                  .join(" / ") || copyPt.noCurrentClass}
              </span>
            </span>
            <span className="text-caption text-interactive">{copyPt.include}</span>
          </button>
        ))
      )}
      {query.data?.rows.length === 0 && (
        <p className={styles.small}>{copyPt.noStudentsFoundNewPeopleShouldRegisteredAsLeads}</p>
      )}
    </div>
  );
}

function StudentSearchPagination({
  query,
  page,
  setPage,
}: {
  query: StudentsQuery;
  page: number;
  setPage: (value: number) => void;
}): ReactJSX.Element | null {
  if (!query.data || query.data.total <= STUDENT_PAGE_SIZE) return null;
  return (
    <div className={styles.row}>
      <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>
        {copyPt.previous}
      </Button>
      <span className={styles.small}>
        {copyPt.page} {page}
      </span>
      <Button
        size="sm"
        variant="ghost"
        disabled={page * STUDENT_PAGE_SIZE >= query.data.total}
        onClick={() => setPage(page + 1)}
      >
        {copyPt.next}
      </Button>
    </div>
  );
}
