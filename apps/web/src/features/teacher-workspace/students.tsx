"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import { createParser, parseAsString, useQueryState } from "nuqs";
import { TriangleAlert } from "lucide-react";
import { trpc } from "~/lib/trpc";
import { ClassRecordDialog } from "~/features/class-records/class-record-dialog";
import { TeacherPage, TeacherQueryState } from "./shared";
import { DirectoryTools, directoryMatches, GroupedStudents } from "./directory";
import { TeacherListLoading } from "./list-loading";
import { TeacherStudentTabs } from "./student-detail";
import { attentionReasons, useTeacherMetrics } from "./dashboard/model";
import styles from "./workspace.module.css";
import rowStyles from "./directory.module.css";

/** `?atencao=1` (the home's link) narrows the list to students with a sign of attention. */
const attentionParam = createParser<boolean>({
  parse: (value) => (value === "1" || value === "true" ? true : null),
  serialize: () => "1",
});

export function TeacherStudents(): ReactJSX.Element {
  const query = trpc.teacherWorkspace.students.useQuery();
  const metrics = useTeacherMetrics();
  const [search, setSearch] = useState("");
  const [history, setHistory] = useState(false);
  const [attention, setAttention] = useQueryState("atencao", attentionParam.withDefault(false));
  const indicators = new Map(metrics.data?.students.map((row) => [row.id, row]));
  const flagged = new Set(
    metrics.data?.students.filter((row) => attentionReasons(row).length > 0).map((row) => row.id),
  );
  const rows = query.data?.filter(
    (row) =>
      (history || row.current) &&
      (!attention || flagged.has(row.id)) &&
      directoryMatches([row.name, ...row.classes.map((group) => group.name)].join(" "), search),
  );
  return (
    <TeacherPage
      title={copyPt.students}
      description={copyPt.healthAttendanceAndAverageOfEachCurrentStudent}
      actions={
        rows && (
          <span className={styles.count}>
            {rows.length} {rows.length === 1 ? "aluno" : "alunos"}
          </span>
        )
      }
    >
      <DirectoryTools
        subject="aluno"
        search={search}
        onSearch={setSearch}
        history={history}
        onHistory={setHistory}
      >
        {metrics.data && (
          <button
            type="button"
            className={rowStyles.attentionToggle}
            aria-pressed={attention}
            onClick={() => void setAttention(attention ? null : true)}
          >
            <TriangleAlert aria-hidden="true" className="size-4" />
            {copyPt.needsAttention}
            <span className={rowStyles.attentionCount}>{flagged.size}</span>
          </button>
        )}
      </DirectoryTools>
      <TeacherQueryState
        loading={<TeacherListLoading kind="students" label={copyPt.loadingYourStudents} />}
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {rows && <GroupedStudents students={rows} metrics={indicators} />}
    </TeacherPage>
  );
}

export function TeacherStudent({ id }: { id: string }): ReactJSX.Element {
  const query = trpc.teacherWorkspace.student.useQuery({ id });
  const [tab, setTab] = useQueryState("secao", parseAsString.withDefault("acompanhamento"));
  const [lesson, setLesson] = useState<string | null>(null);
  return (
    <TeacherPage
      title={query.data?.name ?? copyPt.student}
      description={
        query.data?.classes.map((row) => row.name).join(" · ") ||
        copyPt.recordsUnderYourResponsibility
      }
      back="/professor/alunos"
    >
      <TeacherQueryState
        label={copyPt.loadingStudent}
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {query.data && (
        <TeacherStudentTabs
          detail={query.data}
          id={id}
          tab={tab}
          onTab={(value) => void setTab(value)}
          onLesson={setLesson}
        />
      )}
      {lesson && <ClassRecordDialog id={lesson} onClose={() => setLesson(null)} />}
    </TeacherPage>
  );
}
