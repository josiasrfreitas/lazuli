import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { StudentAvatar } from "~/components/student-avatar";
import type { JSX as ReactJSX, ReactNode } from "react";
import Link from "next/link";
import { Badge, Button, Input } from "@lazuli/ui";
import { History } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { TeacherLinkRow } from "./shared";
import {
  HEALTH,
  attendanceRate,
  formatGrade,
  formatRate,
  gradeTone,
  type MetricStudent,
} from "./dashboard/model";
import { ratioTone, type KitTone } from "./kit/kit";
import styles from "./workspace.module.css";
import rows from "./directory.module.css";

const TONE_BADGE: Record<KitTone, "success" | "destructive" | "warning" | "neutral" | "info"> = {
  present: "success",
  absent: "destructive",
  warning: "warning",
  neutral: "neutral",
  default: "info",
};

/** Compact indicators beside a student's name: health, attendance and grade average. */
export function StudentIndicators({ metric }: { metric: MetricStudent }): ReactJSX.Element {
  const rate = attendanceRate(metric.attendance);
  const health = HEALTH[metric.level];
  return (
    <span className={rows.indicators}>
      {metric.level !== "HEALTHY" && metric.level !== "INSUFFICIENT_DATA" && (
        <Badge variant={TONE_BADGE[health.tone]}>{health.label}</Badge>
      )}
      <span
        className={rows.indicator}
        data-tone={ratioTone(rate)}
        title={copyPt.attendanceInTheSemester}
      >
        <abbr title={copyPt.attendance}>{copyPt.att}</abbr> {formatRate(rate)}
      </span>
      <span
        className={rows.indicator}
        data-tone={gradeTone(metric.grades)}
        title={copyPt.averageGrade}
      >
        {metric.grades === null
          ? copyPt.noGrades
          : formatMessage(copyPt.formatAverage2, formatGrade(metric.grades))}
      </span>
      {metric.pending > 0 && (
        <span className={rows.indicator} data-tone="warning">
          {metric.pending === 1
            ? copyPt.value1OpenIncident
            : formatMessage(copyPt.formatOpenIncidents, metric.pending)}
        </span>
      )}
    </span>
  );
}

export type WorkspaceStudent = RouterOutputs["teacherWorkspace"]["students"][number];

export function DirectoryTools({
  subject,
  search,
  onSearch,
  history,
  onHistory,
  children,
}: {
  subject: "aluno" | "turma";
  search: string;
  onSearch: (value: string) => void;
  history: boolean;
  onHistory: (value: boolean) => void;
  children?: ReactNode;
}): ReactJSX.Element {
  return (
    <div className={styles.tools}>
      <div className={styles.search}>
        <Input
          aria-label={formatMessage(copyPt.formatSearch, subject)}
          placeholder={subject === "aluno" ? copyPt.searchStudentOrClass : copyPt.searchClass}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </div>
      <Button
        variant={history ? "secondary" : "ghost"}
        size="sm"
        aria-label={copyPt.includeHistory}
        aria-pressed={history}
        onClick={() => onHistory(!history)}
      >
        <History aria-hidden="true" />
        {copyPt.history}
      </Button>
      {children}
    </div>
  );
}

export function directoryMatches(value: string, search: string): boolean {
  return normalizeDirectoryText(value).includes(normalizeDirectoryText(search.trim()));
}

function normalizeDirectoryText(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

export function groupStudents(
  students: WorkspaceStudent[],
): { id: string; name: string; students: WorkspaceStudent[] }[] {
  const groups = new Map<string, { id: string; name: string; students: WorkspaceStudent[] }>();
  for (const student of students) {
    const memberships =
      student.classes.length > 0
        ? student.classes
        : [{ id: "", name: "Acompanhamento individual" }];
    for (const membership of memberships) {
      const group = groups.get(membership.id) ?? {
        id: membership.id,
        name: membership.name,
        students: [],
      };
      if (!group.students.some((row) => row.id === student.id)) group.students.push(student);
      groups.set(membership.id, group);
    }
  }
  return [...groups.values()].toSorted((left, right) =>
    left.id ? (right.id ? left.name.localeCompare(right.name, "pt-BR") : -1) : 1,
  );
}

export function TeacherStudentRow({
  student,
  classId,
  metric,
}: {
  student: WorkspaceStudent;
  classId?: string;
  metric?: MetricStudent | undefined;
}): ReactJSX.Element {
  const stages = [
    ...new Set(
      student.classes
        .filter((group) => !classId || group.id === classId)
        .flatMap((group) => group.progress.map((progress) => progress.stage)),
    ),
  ];
  return (
    <TeacherLinkRow
      href={`/professor/alunos/${student.id}`}
      title={student.name}
      leading={<StudentAvatar name={student.name} colorKey={student.id} />}
      trailing={!student.current && <Badge variant="neutral">{copyPt.history}</Badge>}
    >
      {stages.length > 0 && <span className={rows.line}>{stages.join(" · ")}</span>}
      {metric && <StudentIndicators metric={metric} />}
    </TeacherLinkRow>
  );
}

export function GroupedStudents({
  students,
  metrics,
}: {
  students: WorkspaceStudent[];
  metrics?: Map<string, MetricStudent>;
}): ReactJSX.Element {
  return (
    <div className={styles.groups}>
      {groupStudents(students).map((group) => (
        <section key={group.id} className={styles.group} aria-label={group.name}>
          <header className={styles.groupHeader}>
            <h2>
              {group.id ? (
                <Link href={`/professor/turmas/${group.id}`}>{group.name}</Link>
              ) : (
                group.name
              )}
            </h2>
            <span className={styles.count}>
              {group.students.length} {group.students.length === 1 ? "aluno" : "alunos"}
            </span>
          </header>
          <ul className={styles.list}>
            {group.students.map((student) => (
              <li key={student.id}>
                <TeacherStudentRow
                  student={student}
                  classId={group.id}
                  metric={metrics?.get(student.id)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {students.length === 0 && <p className={styles.empty}>{copyPt.noStudentFound2}</p>}
    </div>
  );
}
