"use client";
import copyPt from "../../i18n/pt";
import { RefreshCw, ChartNoAxesCombined } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";
import { ToastAlert, Button, Field, Label, SearchSelect } from "@lazuli/ui";
import { normalizeSearch } from "@lazuli/domain";
import { ClassPerformanceLoading } from "./assessment-loading";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "~/features/classes/form-controls";
import { ClassPerformanceChart } from "./class-chart";
import { AssessmentSummary } from "./assessment-summary";
import { STATUS_LABELS, type Assessment } from "./shared";
import styles from "./class-performance.module.css";

export function ClassPerformance({ classId }: { classId: string }): ReactElement {
  const query = trpc.assessments.class.useQuery({ classId });
  if (query.isPending)
    return (
      <div className={styles.loading}>
        <ClassPerformanceLoading />
      </div>
    );
  if (query.isError)
    return (
      <ToastAlert variant="destructive">
        {copyPt.unableToLoadPerformance}
        <Button variant="secondary" onClick={() => void query.refetch()}>
          <RefreshCw aria-hidden="true" />
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!query.data.some((row) => row.grades.length > 0))
    return (
      <section className={styles.workspace} aria-label={copyPt.classPerformance}>
        <h2 className={styles.heading}>{copyPt.classPerformance}</h2>
        <div className={styles.empty} role="status">
          <ChartNoAxesCombined aria-hidden="true" />
          <h3>{copyPt.theGraphicsAreStillInTheRange}</h3>
          <p>{copyPt.onceFirstGradesReleasedClassPerformanceAppearsHere}</p>
        </div>
      </section>
    );
  return <PerformanceWorkspace key={classId} rows={query.data} />;
}
function PerformanceWorkspace({ rows }: { rows: Assessment[] }): ReactElement {
  const [studentId, setStudentId] = useState("none");
  const [stageId, setStageId] = useState("all");
  const stages = [...new Map(rows.map((row) => [row.stage.id, row.stage.name])).entries()];
  const visible = stageId === "all" ? rows : rows.filter((row) => row.stage.id === stageId);
  const selected = visible.find((row) => row.student.id === studentId);
  return (
    <section className={styles.workspace} aria-label={copyPt.classPerformance}>
      <PerformanceHeader
        stages={stages}
        stageId={stageId}
        onStageChange={(value) => {
          setStageId(value);
          setStudentId("none");
        }}
      >
        <StudentSearch key={stageId} rows={visible} selected={selected} onChange={setStudentId} />
      </PerformanceHeader>
      {rows.length === 0 ? (
        <p className="text-caption text-muted-foreground">
          {copyPt.performanceAppearsWhenThereAreStudentsCurrentCourseClass}
        </p>
      ) : (
        <>
          <PerformanceCounts rows={visible} />
          <MixedStagesNotice show={stages.length > 1 && stageId === "all"} />
          <div className={styles.content} data-comparing={!!selected}>
            <ClassPerformanceChart rows={visible} selected={selected} />
            {selected && <StudentAssessment selected={selected} />}
          </div>
        </>
      )}
    </section>
  );
}
function StudentSearch({
  rows,
  selected,
  onChange,
}: {
  rows: Assessment[];
  selected: Assessment | undefined;
  onChange: (value: string) => void;
}): ReactElement {
  const [search, setSearch] = useState("");
  const students = [...new Map(rows.map((row) => [row.student.id, row.student])).values()];
  return (
    <Field name="performance-student" className="w-80 max-w-full">
      <Label className="sr-only">{copyPt.compareWithAStudent}</Label>
      <SearchSelect
        name="performance-student"
        placeholder={copyPt.searchStudentToCompare}
        showSearchIcon
        openOnFocus
        query={search}
        onQueryChange={setSearch}
        value={selected ? { id: selected.student.id, label: selected.student.fullName } : null}
        options={students
          .filter((student) => normalizeSearch(student.fullName).includes(normalizeSearch(search)))
          .map((student) => ({ id: student.id, label: student.fullName }))}
        onSelect={(option) => {
          onChange(option.id);
          setSearch("");
        }}
        onClear={() => {
          onChange("none");
          setSearch("");
        }}
        emptyMessage={copyPt.noStudentsFoundInThisClass}
      />
    </Field>
  );
}
function StudentAssessment({ selected }: { selected: Assessment }): ReactElement {
  return (
    <div
      className={styles.studentDetails}
      tabIndex={0}
      role="region"
      aria-label={copyPt.assessmentsOfTheSelectedStudent}
    >
      <AssessmentSummary key={selected.progressId} data={selected} chart={false} />
    </div>
  );
}
function MixedStagesNotice({ show }: { show: boolean }): ReactElement | null {
  if (!show) return null;
  return (
    <p className="text-caption text-muted-foreground">
      {copyPt.classBringsTogetherDifferentStagesFilterSameTimeCourse}
    </p>
  );
}
function PerformanceHeader({
  stages,
  stageId,
  onStageChange,
  children,
}: {
  stages: [string, string][];
  stageId: string;
  onStageChange: (value: string) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <header className={styles.header}>
      <div className={styles.headingRow}>
        <h2 className={styles.heading}>{copyPt.classPerformance}</h2>
        <div className={styles.headerControls}>
          {stages.length > 1 && (
            <div className="w-full sm:w-56">
              <SelectControl
                name="performance-stage"
                label={copyPt.stage}
                hideLabel
                value={stageId}
                onChange={onStageChange}
                choices={[
                  { value: "all", label: copyPt.allStages },
                  ...stages.map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
          )}
          {children}
        </div>
      </div>
      <p className="text-caption text-muted-foreground">
        {copyPt.competenceLearningStudentsWithCurrentEmployment}
      </p>
    </header>
  );
}
function PerformanceCounts({ rows }: { rows: Assessment[] }): ReactElement {
  return (
    <dl className="grid grid-cols-3 divide-x divide-border border-y border-border py-2">
      {(["SUFFICIENT", "NEEDS_SUPPORT", "INCOMPLETE"] as const).map((status, index) => (
        <div key={status} className={index ? "px-3 sm:px-5" : "pr-3 sm:pr-5"}>
          <dd
            className={`font-numeric text-lg font-semibold tabular-nums ${status === "NEEDS_SUPPORT" ? "text-warning" : "text-heading"}`}
          >
            {rows.filter((row) => row.status === status).length}
          </dd>
          <dt className="mt-1 text-caption text-muted-foreground">{STATUS_LABELS[status]}</dt>
        </div>
      ))}
    </dl>
  );
}
