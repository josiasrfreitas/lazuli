import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  className,
  firstAndLast,
  joined,
  scheduleText,
  shortDate,
  type RecordClass,
  type TeacherRecord,
} from "./format";

/** Where the page that holds the list takes the reader; a class has its own address. */
export type AttentionTarget = "classes" | "students" | "incidents";
export type AttentionItem = {
  id: string;
  tone: "warning" | "danger" | "info";
  title: string;
  detail: string;
  action: { label: string } & ({ href: string } | { target: AttentionTarget });
};

const MAX_CALL_LINES = 2;
const MAX_NAMES = 3;
const phaseName = (phase: "BLOCK_ONE" | "BLOCK_TWO"): string =>
  phase === "BLOCK_ONE" ? copyPt.unit12 : copyPt.unit2;

/** Everything waiting for someone, strongest first; a missing grade is information, not an alert. */
export function attentionItems(data: TeacherRecord, back: string): AttentionItem[] {
  return [
    ...callItems(data, back),
    ...priorityItems(data),
    ...incidentItems(data),
    ...gradeItems(data, back),
  ];
}

type Waiting = { row: RecordClass; lessons: { sessionId: string; date: string }[] };

/** Up to two classes are named one by one; more become a single line. */
function callItems(data: TeacherRecord, back: string): AttentionItem[] {
  const waiting = data.attention.calls.flatMap(({ classId, lessons }) => {
    const row = data.classes.find((item) => item.id === classId);
    return row && lessons.length > 0 ? [{ row, lessons }] : [];
  });
  if (waiting.length <= MAX_CALL_LINES) return waiting.map((item) => callItem(item, back));
  const total = waiting.reduce((sum, { lessons }) => sum + lessons.length, 0);
  return [
    {
      id: "calls",
      tone: "warning",
      title: formatMessage(copyPt.formatCallsUnconfirmedInClasses, total, waiting.length),
      detail: joined(waiting.map(({ row, lessons }) => `${className(row)} (${lessons.length})`)),
      action: { label: copyPt.inicioShortcutClasses, target: "classes" },
    },
  ];
}

function callItem({ row, lessons }: Waiting, back: string): AttentionItem {
  const [first] = lessons;
  const single = lessons.length === 1;
  const dates = joined(lessons.map((lesson) => shortDate(lesson.date)));
  return {
    id: `calls-${row.id}`,
    tone: "warning",
    title: formatMessage(
      single ? copyPt.formatCallUnconfirmedInClass : copyPt.formatCallsUnconfirmedInClass,
      lessons.length,
      className(row),
    ),
    detail: formatMessage(
      single ? copyPt.formatScheduleLessonOf : copyPt.formatScheduleLessonsOf,
      scheduleText(row.schedule),
      dates,
    ),
    action: {
      label: single ? copyPt.viewLesson : copyPt.viewLessons,
      href: classHref(row.id, { secao: "aulas", aula: first?.sessionId ?? "", voltar: back }),
    },
  };
}

function priorityItems(data: TeacherRecord): AttentionItem[] {
  const rows = data.attention.students.filter((row) => row.level === "PRIORITY");
  if (rows.length === 0) return [];
  return [
    {
      id: "priority",
      tone: "danger",
      title: formatMessage(
        rows.length === 1
          ? copyPt.formatStudentInPriorityFollowUp
          : copyPt.formatStudentsInPriorityFollowUp,
        rows.length,
      ),
      detail: namesOf(
        data,
        rows.map((row) => row.id),
      ),
      action: { label: copyPt.viewStudents, target: "students" },
    },
  ];
}

function incidentItems(data: TeacherRecord): AttentionItem[] {
  const { occurrenceIds } = data.attention;
  const latest = data.occurrences.find((row) => row.id === occurrenceIds[0]);
  if (!latest) return [];
  return [
    {
      id: "incidents",
      tone: "warning",
      title: formatMessage(
        occurrenceIds.length === 1
          ? copyPt.formatOpenIncidentWithoutIntervention
          : copyPt.formatOpenIncidentsWithoutIntervention,
        occurrenceIds.length,
      ),
      detail: latest.date
        ? formatMessage(copyPt.formatLatestIncidentOn, shortDate(latest.date), latest.title)
        : latest.title,
      action: { label: copyPt.goToIncidents, target: "incidents" },
    },
  ];
}

function gradeItems(data: TeacherRecord, back: string): AttentionItem[] {
  return data.attention.missingGrades.map(({ classId, stageId, stageName, phase, studentIds }) => ({
    id: `grades-${classId}-${stageId}-${phase}`,
    tone: "info",
    title: formatMessage(
      studentIds.length === 1
        ? copyPt.formatStudentWithoutGrade
        : copyPt.formatStudentsWithoutGrade,
      studentIds.length,
      phaseName(phase),
      stageName,
    ),
    detail: formatMessage(copyPt.formatClassmatesHaveTheGrade, namesOf(data, studentIds)),
    action: {
      label: copyPt.viewClass,
      href: classHref(classId, { secao: "desempenho", voltar: back }),
    },
  }));
}

function classHref(id: string, query: Record<string, string>): string {
  return `/turmas/${id}?${new URLSearchParams(query).toString()}`;
}

function namesOf(data: TeacherRecord, ids: readonly string[]): string {
  const names = new Map(data.students.map((row) => [row.id, firstAndLast(row.name)]));
  const shown = ids.slice(0, MAX_NAMES).flatMap((id) => names.get(id) ?? []);
  const rest = ids.length - shown.length;
  return joined(rest > 0 ? [...shown, formatMessage(copyPt.formatAndMore, rest)] : shown);
}
