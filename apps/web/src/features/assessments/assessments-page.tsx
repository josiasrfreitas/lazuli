"use client";
import copyPt from "../../i18n/pt";
import { RefreshCw } from "lucide-react";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { ToastAlert, Button, InlineSkeleton } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "~/features/classes/form-controls";
import { ClassPerformance } from "./class-performance";
import { ClassPerformanceLoading } from "./assessment-loading";
type AssessmentClass = RouterOutputs["assessments"]["classes"][number];
export function AssessmentsPage(): ReactElement {
  const query = trpc.assessments.classes.useQuery();
  const [selected, setSelected] = useState("");
  const current = query.data?.find((row) => row.id === selected) ?? query.data?.[0];
  return (
    <div className="mx-auto grid h-full w-full max-w-7xl content-start gap-4 overflow-y-auto p-4 sm:p-6">
      <AssessmentsHeader
        loading={query.isPending}
        current={current}
        classes={query.data ?? []}
        onSelect={setSelected}
      />
      {query.isPending && <ClassPerformanceLoading />}
      {query.error && (
        <ToastAlert variant="destructive">
          {copyPt.unableToLoadTheClasses}
          <Button variant="secondary" onClick={() => void query.refetch()}>
            <RefreshCw aria-hidden="true" />
            {copyPt.tryAgain2}
          </Button>
        </ToastAlert>
      )}
      {current && <ClassPerformance classId={current.id} />}
      {query.data?.length === 0 && (
        <p className="text-caption text-muted-foreground">
          {copyPt.noClassUnderYourResponsibilityAtThisTime}
        </p>
      )}
    </div>
  );
}
function AssessmentsHeader({
  loading,
  current,
  classes,
  onSelect,
}: {
  loading: boolean;
  current: AssessmentClass | undefined;
  classes: AssessmentClass[];
  onSelect: (id: string) => void;
}): ReactElement {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-(length:--lz-text-page-title) leading-(--lz-leading-page-title) font-medium tracking-(--lz-tracking-display)">
          {copyPt.assessments}
        </h1>
        <p className="mt-1 text-caption text-muted-foreground">
          {copyPt.followTheSkillsAndRegisterYourClassGrades}
        </p>
      </div>
      {loading ? (
        <div className="grid w-full gap-2 sm:w-72" aria-hidden="true">
          <span className="text-caption text-muted-foreground">{copyPt.class}</span>
          <InlineSkeleton className="h-8 w-full rounded-sm" />
        </div>
      ) : (
        current && (
          <div className="w-full sm:w-72">
            <SelectControl
              name="assessment-class"
              label={copyPt.class}
              value={current.id}
              onChange={onSelect}
              choices={classes.map((row) => ({
                value: row.id,
                label: `${row.name} · ${row.semester}`,
              }))}
            />
          </div>
        )
      )}
    </header>
  );
}
