import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, Tabs, TabsList, TabsTab, TabsPanel } from "@lazuli/ui";
import { formatDateOnlyBR } from "~/lib/format";
import { schoolToday } from "~/features/class-records/calendar-model";
import { PlanningWorkspace } from "~/features/stage-planning/workspace";
import { TeacherStudentRow } from "./directory";
import { chamadaHref } from "./home-today";
import { Metric, MetricGrid, ratioTone } from "./kit/kit";
import {
  attendanceRate,
  attentionReasons,
  formatGrade,
  formatRate,
  gradeTone,
  type MetricClass,
  type MetricStudent,
} from "./dashboard/model";
import styles from "./workspace.module.css";
import detailStyles from "./class-detail.module.css";

type ClassDetail = RouterOutputs["teacherWorkspace"]["class"];
type Lesson = ClassDetail["lessons"][number];

/** The class at a glance: semester figures from the same evidence the coordination reads. */
export function ClassSummary({
  metric,
  students,
}: {
  metric: MetricClass;
  students: Map<string, MetricStudent>;
}): ReactJSX.Element {
  const rate = attendanceRate(metric.attendance);
  const attention = metric.studentIds.filter((id) => {
    const student = students.get(id);
    return student ? attentionReasons(student).length > 0 : false;
  }).length;
  return (
    <MetricGrid label={copyPt.classIndicators}>
      <Metric label={copyPt.students} value={metric.studentCount} detail="Matriculados agora" />
      <Metric
        label={copyPt.attendance}
        value={formatRate(rate)}
        tone={ratioTone(rate)}
        detail="No semestre"
      />
      <Metric
        label={copyPt.averageGrade}
        value={formatGrade(metric.grades)}
        tone={gradeTone(metric.grades)}
        detail="Escala 0–100"
      />
      <Metric
        label={copyPt.confirmedAttendanceRecords}
        value={`${metric.calls.confirmed}/${metric.calls.due}`}
        tone={metric.calls.confirmed < metric.calls.due ? "warning" : "default"}
        detail={
          metric.calls.confirmed < metric.calls.due
            ? formatMessage(copyPt.formatToConfirm, metric.calls.due - metric.calls.confirmed)
            : copyPt.allInGoodTime
        }
      />
      <Metric
        label={copyPt.needsAttention}
        value={attention}
        tone={attention ? "warning" : "default"}
        detail={attention === 1 ? "aluno" : "alunos"}
      />
    </MetricGrid>
  );
}

export function TeacherClassTabs({
  detail,
  id,
  tab,
  onTab,
  onSelect,
  students,
}: {
  detail: ClassDetail;
  id: string;
  tab: string;
  onTab: (value: string) => void;
  onSelect: (id: string) => void;
  students?: Map<string, MetricStudent>;
}): ReactJSX.Element {
  const showPlanning = detail.current && detail.scheduleType !== "PERSONALIZED";
  return (
    <Tabs value={tab} onValueChange={onTab} variant="underline">
      <TabsList aria-label={copyPt.classSections}>
        <TabsTab value="aulas">{copyPt.lessons}</TabsTab>
        <TabsTab value="alunos">{copyPt.students}</TabsTab>
        {showPlanning && <TabsTab value="planejamento">{copyPt.planning}</TabsTab>}
      </TabsList>
      <TabsPanel value="aulas">
        <LessonList lessons={detail.lessons} onSelect={onSelect} />
      </TabsPanel>
      <TabsPanel value="alunos">
        <StudentList detail={detail} id={id} students={students} />
      </TabsPanel>
      {showPlanning && (
        <TabsPanel value="planejamento">
          <div className="min-w-0 pt-4">
            <PlanningWorkspace classId={id} />
          </div>
        </TabsPanel>
      )}
    </Tabs>
  );
}

function LessonList({
  lessons,
  onSelect,
}: {
  lessons: Lesson[];
  onSelect: (id: string) => void;
}): ReactJSX.Element {
  const today = schoolToday();
  if (lessons.length === 0)
    return <p className={styles.empty}>{copyPt.noLessonsAssignedAtThisTime}</p>;
  const ordered = lessons.toSorted(
    (left, right) =>
      left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime),
  );
  const given = ordered.filter((lesson) => lesson.date <= today).toReversed();
  const upcoming = ordered.filter((lesson) => lesson.date > today);
  return (
    <div className={detailStyles.lessonGroups}>
      {[
        { key: "given", title: copyPt.throughToday, rows: given },
        { key: "upcoming", title: copyPt.nextLessons, rows: upcoming },
      ]
        .filter((group) => group.rows.length > 0)
        .map((group) => (
          <section key={group.key} aria-labelledby={`lessons-${group.key}`}>
            <h3 id={`lessons-${group.key}`} className={detailStyles.groupTitle}>
              {group.title}
              <span>{group.rows.length}</span>
            </h3>
            <ul className={styles.list}>
              {group.rows.map((lesson) => (
                <LessonRow key={lesson.id} lesson={lesson} onSelect={onSelect} today={today} />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

function LessonRow({
  lesson,
  onSelect,
  today,
}: {
  lesson: Lesson;
  onSelect: (id: string) => void;
  today: string;
}): ReactJSX.Element {
  const callable = lesson.state !== "CANCELLED" && lesson.date <= today;
  return (
    <li className={detailStyles.lesson}>
      <button
        type="button"
        className={detailStyles.lessonOpen}
        onClick={() => onSelect(lesson.id)}
        aria-label={formatMessage(copyPt.formatOpenLessonRecordFor, formatDateOnlyBR(lesson.date))}
      >
        <span className={detailStyles.lessonDate}>
          {formatDateOnlyBR(lesson.date)}
          {lesson.date === today && <Badge variant="info">{copyPt.today}</Badge>}
        </span>
        <span className={detailStyles.lessonMeta}>
          {lesson.startTime}–{lesson.endTime}
          {lesson.teacher && ` · ${lesson.teacher}`}
        </span>
      </button>
      <Badge variant={lessonStateVariant(lesson.state)}>{lessonStateLabel(lesson.state)}</Badge>
      {callable ? (
        <Link
          href={chamadaHref(lesson.id)}
          className={detailStyles.call}
          data-pending={
            lesson.state === "PENDING" ||
            (lesson.date === today && lesson.state !== "RECORDED") ||
            undefined
          }
          aria-label={formatMessage(copyPt.formatAttendanceFor, formatDateOnlyBR(lesson.date))}
        >
          <ClipboardCheck aria-hidden="true" className="size-4" />
          <span>{copyPt.attendance2}</span>
        </Link>
      ) : (
        <span className={detailStyles.callSpacer} aria-hidden="true" />
      )}
    </li>
  );
}

function lessonStateVariant(state: Lesson["state"]): "warning" | "success" | "neutral" {
  if (state === "PENDING") return "warning";
  return state === "RECORDED" ? "success" : "neutral";
}

function lessonStateLabel(state: Lesson["state"]): string {
  if (state === "PENDING") return copyPt.unregistered;
  if (state === "RECORDED") return copyPt.registered;
  if (state === "CANCELLED") return copyPt.cancelledFeminine;
  return copyPt.scheduledFeminine;
}

function StudentList({
  detail,
  id,
  students,
}: {
  detail: ClassDetail;
  id: string;
  students?: Map<string, MetricStudent> | undefined;
}): ReactJSX.Element {
  return (
    <>
      <ul className={`${styles.list} ${detailStyles.roster}`}>
        {detail.students.map((student) => (
          <li key={student.id}>
            <TeacherStudentRow student={student} classId={id} metric={students?.get(student.id)} />
          </li>
        ))}
      </ul>
      {detail.students.length === 0 && (
        <p className={styles.empty}>
          {detail.current
            ? copyPt.noLinkedStudents
            : copyPt.classHistoryPleaseConsultStudentsTheirClassRecords}
        </p>
      )}
    </>
  );
}
