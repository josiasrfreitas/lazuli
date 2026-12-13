"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { trpc } from "~/lib/trpc";
import { ClassRecordDialog } from "~/features/class-records/class-record-dialog";
import { TeacherPage, TeacherQueryState } from "./shared";
import { DirectoryTools, directoryMatches } from "./directory";
import { TeacherClassList } from "./class-list";
import { ClassSummary, TeacherClassTabs } from "./class-detail";
import { TeacherListLoading } from "./list-loading";
import { useTeacherMetrics } from "./dashboard/model";
import styles from "./workspace.module.css";

export function TeacherClasses(): ReactJSX.Element {
  const query = trpc.teacherWorkspace.classes.useQuery();
  const metrics = useTeacherMetrics();
  const indicators = new Map(metrics.data?.classes.map((row) => [row.id, row]));
  const [search, setSearch] = useState("");
  const [historical, setHistorical] = useState(false);
  const rows = query.data?.filter(
    (row) =>
      (historical || row.current) &&
      directoryMatches(`${row.name} ${row.stage} ${row.semester.name}`, search),
  );
  return (
    <TeacherPage
      title={copyPt.classes}
      description={copyPt.attendanceAndAverageOfTheSemesterInEachClass}
      actions={
        rows && (
          <span className={styles.count}>
            {rows.length} {rows.length === 1 ? "turma" : "turmas"}
          </span>
        )
      }
    >
      <DirectoryTools
        subject="turma"
        search={search}
        onSearch={setSearch}
        history={historical}
        onHistory={setHistorical}
      />
      <TeacherQueryState
        loading={<TeacherListLoading kind="classes" label={copyPt.loadingYourClasses} />}
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {rows && <TeacherClassList classes={rows} metrics={indicators} />}
    </TeacherPage>
  );
}

export function TeacherClass({
  id,
  defaultSection = "aulas",
}: {
  id: string;
  defaultSection?: "aulas" | "planejamento";
}): ReactJSX.Element {
  const query = trpc.teacherWorkspace.class.useQuery({ id });
  const metrics = useTeacherMetrics();
  const metric = metrics.data?.classes.find((row) => row.id === id);
  const students = new Map(metrics.data?.students.map((row) => [row.id, row]));
  const [selected, setSelected] = useQueryState("sessao", parseAsString);
  const [requested, setTab] = useQueryState("secao", parseAsString.withDefault(defaultSection));
  const tab = teacherClassSection(requested, query.data);
  const recordId = recordToOpen({ selected, tab, detail: query.data });
  return (
    <TeacherPage
      title={query.data?.name ?? copyPt.class}
      description={classDescription(query.data)}
      back="/professor/turmas"
    >
      <TeacherQueryState
        label={copyPt.loadingClass}
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {metric && <ClassSummary metric={metric} students={students} />}
      {query.data && (
        <TeacherClassTabs
          detail={query.data}
          id={id}
          tab={tab}
          onTab={(value) => void setTab(value)}
          onSelect={(value) => void setSelected(value)}
          students={students}
        />
      )}
      {recordId && <ClassRecordDialog id={recordId} onClose={() => void setSelected(null)} />}
    </TeacherPage>
  );
}

function recordToOpen({
  selected,
  tab,
  detail,
}: {
  selected: string | null;
  tab: string;
  detail: { lessons: ReadonlyArray<{ id: string }> } | undefined;
}): string | null {
  if (!selected || tab !== "aulas") return null;
  return detail?.lessons.some((row) => row.id === selected) ? selected : null;
}

function classDescription(
  detail: { stage: string; semester: { name: string } } | undefined,
): string | undefined {
  return detail ? `${detail.stage} · ${detail.semester.name}` : undefined;
}

function teacherClassSection(
  requested: string,
  detail?: { current: boolean; scheduleType: string },
): string {
  if (requested === "alunos") return requested;
  if (requested === "planejamento" && detail?.current && detail.scheduleType !== "PERSONALIZED")
    return requested;
  return "aulas";
}
