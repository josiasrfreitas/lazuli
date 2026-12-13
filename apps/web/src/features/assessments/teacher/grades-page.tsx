"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { parseAsString, useQueryState } from "nuqs";
import { PencilLine } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { SelectControl } from "~/features/classes/form-controls";
import { TeacherPage, TeacherQueryState } from "~/features/teacher-workspace/shared";
import { Panel } from "~/features/teacher-workspace/kit/kit";
import { ClassPerformanceLoading } from "../assessment-loading";
import type { Assessment } from "../shared";
import { ClassOverview, type StatusFilter } from "./class-overview";
import { StudentGradeList } from "./student-grade-list";
import styles from "./grades.module.css";

type GradeClass = RouterOutputs["assessments"]["classes"][number];
const INLINE_CLASS_LIMIT = 5;

export function entryHref(classId: string, stageId: string | null): string {
  const params = new URLSearchParams({ turma: classId });
  if (stageId && stageId !== "all") params.set("estagio", stageId);
  return `/avaliacoes/lancar?${params.toString()}`;
}

/** Teacher landing for grades: pick a class, read it at a glance, open the class entry. */
export function TeacherGradesPage(): ReactElement {
  const classes = trpc.assessments.classes.useQuery();
  const [classId, setClassId] = useQueryState("turma", parseAsString);
  const [stageId, setStageId] = useQueryState("estagio", parseAsString.withDefault("all"));
  const current = classes.data?.find((row) => row.id === classId) ?? classes.data?.[0];
  return (
    <TeacherPage
      title={copyPt.grades}
      description={copyPt.lanceFollowUpAndCommentOnYourClassGrades}
      actions={
        current && (
          <Button nativeButton={false} render={<Link href={entryHref(current.id, stageId)} />}>
            <PencilLine aria-hidden="true" />
            {copyPt.releaseGrades}
          </Button>
        )
      }
    >
      <TeacherQueryState
        pending={classes.isPending}
        error={classes.error}
        retry={() => void classes.refetch()}
        label={copyPt.loadingClasses}
        loading={<ClassPerformanceLoading />}
      />
      {classes.data?.length === 0 && (
        <Panel>
          <p className="text-sm text-muted-foreground">
            {copyPt.noClassUnderYourResponsibilityAtThisTime}
          </p>
        </Panel>
      )}
      {current && classes.data && (
        <ClassPicker
          classes={classes.data}
          current={current}
          onSelect={(id) => {
            void setClassId(id);
            void setStageId(null);
          }}
        />
      )}
      {current && (
        <ClassGrades
          key={current.id}
          classId={current.id}
          stageId={stageId}
          onStage={(value) => void setStageId(value === "all" ? null : value)}
        />
      )}
    </TeacherPage>
  );
}

function ClassPicker({
  classes,
  current,
  onSelect,
}: {
  classes: GradeClass[];
  current: GradeClass;
  onSelect: (id: string) => void;
}): ReactElement {
  if (classes.length > INLINE_CLASS_LIMIT)
    return (
      <div className="w-full sm:w-80">
        <SelectControl
          name="grades-class"
          label={copyPt.class}
          value={current.id}
          onChange={onSelect}
          choices={classes.map((row) => ({
            value: row.id,
            label: `${row.name} · ${row.semester}`,
          }))}
        />
      </div>
    );
  return (
    <div className={styles.classScroller}>
      <SegmentedControl
        aria-label={copyPt.class}
        className="max-w-none shrink-0"
        value={current.id}
        onValueChange={(value) => {
          if (value) onSelect(value);
        }}
      >
        {classes.map((row) => (
          <SegmentedControlItem key={row.id} value={row.id} className="whitespace-nowrap">
            {row.name}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

function stageView(
  rows: Assessment[],
  stageId: string,
): { stages: [string, string][]; selectedStage: string; inStage: Assessment[] } {
  const stages = [...new Map(rows.map((row) => [row.stage.id, row.stage.name])).entries()];
  const selectedStage = stages.some(([id]) => id === stageId) ? stageId : "all";
  const inStage =
    selectedStage === "all" ? rows : rows.filter((row) => row.stage.id === selectedStage);
  return { stages, selectedStage, inStage };
}

function ClassGrades({
  classId,
  stageId,
  onStage,
}: {
  classId: string;
  stageId: string;
  onStage: (value: string) => void;
}): ReactElement {
  const query = trpc.assessments.class.useQuery({ classId });
  const [filter, setFilter] = useState<StatusFilter>("all");
  if (query.isPending || query.error)
    return (
      <TeacherQueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        label={copyPt.loadingGrades}
        loading={<ClassPerformanceLoading />}
      />
    );
  const { stages, selectedStage, inStage } = stageView(query.data, stageId);
  const visible = filter === "all" ? inStage : inStage.filter((row) => row.status === filter);
  if (query.data.length === 0)
    return (
      <Panel>
        <p className="text-sm text-muted-foreground">
          {copyPt.gradesAppearWhenThereStudentsCurrentCourseClass}
        </p>
      </Panel>
    );
  return (
    <>
      {stages.length > 1 && (
        <div className={styles.stagePicker}>
          <SelectControl
            name="grades-stage"
            label={copyPt.stage}
            value={selectedStage}
            onChange={onStage}
            choices={[
              { value: "all", label: copyPt.allStages },
              ...stages.map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      )}
      {inStage.some((row) => row.grades.length > 0) ? (
        <ClassOverview rows={inStage} filter={filter} onFilter={setFilter} />
      ) : (
        <FirstGrades classId={classId} stageId={selectedStage} />
      )}
      <Panel
        title={copyPt.students}
        description={studentsDescription(visible, filter)}
        labelledBy="grades-students"
      >
        <StudentGradeList rows={visible} showStage={stages.length > 1 && selectedStage === "all"} />
        {visible.length === 0 && (
          <p className="py-4 text-sm text-muted-foreground">{copyPt.noStudentsInThisStatus}</p>
        )}
      </Panel>
    </>
  );
}

function studentsDescription(rows: Assessment[], filter: StatusFilter): string {
  const count = `${rows.length} ${rows.length === 1 ? "aluno" : "alunos"}`;
  if (filter === "all") return formatMessage(copyPt.formatTapAStudentToViewProgressAndNotes, count);
  return formatMessage(copyPt.formatFilteredBySelectedStatus, count);
}

function FirstGrades({ classId, stageId }: { classId: string; stageId: string }): ReactElement {
  return (
    <Panel title={copyPt.noGradeReleasedYet}>
      <div className={styles.empty}>
        <p>{copyPt.enterGradesFirstSkillWholeClassAsGradesAvailable}</p>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link href={entryHref(classId, stageId)} />}
        >
          <PencilLine aria-hidden="true" />
          {copyPt.releaseFirstGrades}
        </Button>
      </div>
    </Panel>
  );
}
