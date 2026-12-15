import { capital, firstAndLast, join, plural, schedule, shortDate, classTitle } from "./format";
import { needsCare, pendingLessons, studentsOf, type ClassRow, type Teacher } from "./model";

export type Target =
  | { kind: "lessons"; classId: string }
  | { kind: "class"; classId: string }
  | { kind: "classes" }
  | { kind: "care" }
  | { kind: "occurrences" };
export type AttentionItem = {
  id: string;
  tone: "warning" | "danger" | "info";
  title: string;
  detail: string;
  /** Absent when the answer is already on the same screen. */
  action?: { label: string; target: Target };
};

const MAX_NAMES = 3;

function names(people: { name: string }[]): string {
  const shown = people.slice(0, MAX_NAMES).map((row) => firstAndLast(row.name));
  const rest = people.length - shown.length;
  return join(rest > 0 ? [...shown, `mais ${rest}`] : shown);
}

const MAX_CALL_LINES = 2;

function callsLine(row: ClassRow): AttentionItem {
  const pending = pendingLessons(row);
  const dates = join(pending.map((lesson) => shortDate(lesson.date)));
  return {
    id: `calls-${row.id}`,
    tone: "warning",
    title: `${plural(pending.length, "chamada", "chamadas")} sem confirmar em ${classTitle(row)}`,
    detail: `${schedule(row.slots)} · ${pending.length === 1 ? "aula de" : "aulas de"} ${dates}`,
    action: {
      label: pending.length === 1 ? "Ver aula" : "Ver aulas",
      target: { kind: "lessons", classId: row.id },
    },
  };
}

/** Up to two classes are named one by one; more become a single line, so nothing else is pushed off. */
function callsItems(classes: ClassRow[]): AttentionItem[] {
  const rows = classes.filter((row) => pendingLessons(row).length > 0);
  if (rows.length <= MAX_CALL_LINES) return rows.map((row) => callsLine(row));
  const total = rows.reduce((sum, row) => sum + pendingLessons(row).length, 0);
  return [
    {
      id: "calls",
      tone: "warning",
      title: `${total} chamadas sem confirmar em ${rows.length} turmas`,
      detail: join(rows.map((row) => `${classTitle(row)} (${pendingLessons(row).length})`)),
      action: { label: "Ver turmas", target: { kind: "classes" } },
    },
  ];
}

/** A grade is missing only when classmates already have it: no deadline is invented here. */
function missingGrades(row: ClassRow): { unit: number; people: ClassRow["students"] } {
  const unit = row.units[1] === null ? 0 : 1;
  const people =
    row.units[unit] === null ? [] : row.students.filter((student) => student.units[unit] === null);
  return { unit: unit + 1, people };
}

function gradesItem(row: ClassRow): AttentionItem[] {
  const { unit, people } = missingGrades(row);
  if (people.length === 0) return [];
  return [
    {
      id: `grades-${row.id}`,
      tone: "info",
      title: `${plural(people.length, "aluno", "alunos")} sem a nota da Unidade ${unit} em ${classTitle(row)}`,
      detail: `O resto da turma já tem: faltam ${names(people)}`,
      action: { label: "Ver turma", target: { kind: "class", classId: row.id } },
    },
  ];
}

/** Inside a class: its name is in the heading and its students are in the table below. */
export function attentionInClass(row: ClassRow, teacher: Teacher): AttentionItem[] {
  const { unit, people } = missingGrades(row);
  const ids = new Set(row.students.map((student) => student.id));
  const loose = teacher.occurrences.filter(
    (item) => item.open && !item.accompanied && ids.has(item.studentId),
  );
  const calls = pendingLessons(row);
  return [
    ...(calls.length > 0
      ? [
          {
            id: "calls",
            tone: "warning" as const,
            title: `${plural(calls.length, "chamada", "chamadas")} sem confirmar`,
            detail: `${calls.length === 1 ? "Aula de" : "Aulas de"} ${join(calls.map((lesson) => shortDate(lesson.date)))}`,
            action: {
              label: calls.length === 1 ? "Ver aula" : "Ver aulas",
              target: { kind: "lessons" as const, classId: row.id },
            },
          },
        ]
      : []),
    ...(loose.length > 0
      ? [
          {
            id: "occurrences",
            tone: "warning" as const,
            title: `${plural(loose.length, "ocorrência aberta", "ocorrências abertas")} sem intervenção`,
            detail: names(
              row.students.filter((student) => loose.some((item) => item.studentId === student.id)),
            ),
          },
        ]
      : []),
    ...(people.length > 0
      ? [
          {
            id: "grades",
            tone: "info" as const,
            title: `${plural(people.length, "aluno", "alunos")} sem a nota da Unidade ${unit}`,
            detail: `O resto da turma já tem: faltam ${names(people)}`,
          },
        ]
      : []),
  ];
}

/** What is waiting for someone now, strongest first. Empty when there is nothing to do. */
export function attentionOf(teacher: Teacher): AttentionItem[] {
  const students = studentsOf(teacher);
  const priority = students.filter((student) => student.level === "PRIORITY");
  const loose = teacher.occurrences.filter((row) => row.open && !row.accompanied);
  return [
    ...callsItems(teacher.classes),
    ...(priority.length > 0
      ? [
          {
            id: "priority",
            tone: "danger" as const,
            title: `${plural(priority.length, "aluno", "alunos")} em acompanhamento prioritário`,
            detail: names(priority),
            action: { label: "Ver alunos", target: { kind: "care" as const } },
          },
        ]
      : []),
    ...(loose.length > 0
      ? [
          {
            id: "occurrences",
            tone: "warning" as const,
            title: `${plural(loose.length, "ocorrência aberta", "ocorrências abertas")} sem intervenção`,
            detail: `Última em ${shortDate(loose[0]?.date ?? "")}: ${loose[0]?.title ?? ""}`,
            action: { label: "Ver ocorrências", target: { kind: "occurrences" as const } },
          },
        ]
      : []),
    ...teacher.classes.flatMap((row) => gradesItem(row)),
  ];
}

/** The same facts, as one short line inside a class. */
export function classPending(row: ClassRow): { calls: string | null; care: string | null } {
  const calls = pendingLessons(row).length;
  const care = row.students.filter((student) => needsCare(student)).length;
  return {
    calls: calls > 0 ? `${plural(calls, "chamada", "chamadas")} sem confirmar` : null,
    care: care > 0 ? `${care} para acompanhar` : null,
  };
}

export function nothingYet(teacher: Teacher): string {
  const calls = teacher.classes.flatMap((row) => pendingLessons(row)).length;
  const unlock = "Score, frequência e notas aparecem com a primeira chamada confirmada.";
  return calls > 0
    ? `${unlock} ${capital(plural(calls, "aula já passou", "aulas já passaram"))}.`
    : unlock;
}
