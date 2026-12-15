import type { calculateStudentHealth } from "@lazuli/domain";

/** Disposable fixtures: nothing here reads or writes real records. */
export const SCENARIOS = [
  { id: "novo", label: "Recém-chegado, nada registrado" },
  { id: "normal", label: "Operação normal" },
  { id: "pendencias", label: "Problemas e pendências" },
  { id: "cheio", label: "10 turmas e 80 alunos" },
  { id: "individual", label: "Só VIP e PPT" },
  { id: "desligado", label: "Desligado" },
  { id: "carregando", label: "Carregando" },
] as const;
export type Scenario = (typeof SCENARIOS)[number]["id"];
export const SCENARIO_IDS = SCENARIOS.map((item) => item.id);

export const DIRECTIONS = ["a", "b", "c"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<Direction, string> = {
  a: "A · Painel",
  b: "B · Turma no centro",
  c: "C · Semana",
};

/** Every section any direction uses, in rail order; each direction picks its own. */
export const SECTIONS = [
  "visao-geral",
  "turmas",
  "alunos",
  "agenda",
  "indicadores",
  "cadastro",
] as const;
export type Section = (typeof SECTIONS)[number];
export const DIRECTION_SECTIONS: Record<Direction, readonly Section[]> = {
  a: ["visao-geral", "turmas", "alunos", "cadastro"],
  b: ["visao-geral", "agenda", "cadastro"],
  c: ["visao-geral", "turmas", "indicadores", "cadastro"],
};

/** The school's day in the prototype, fixed so every capture tells the same story. */
export const TODAY = "2026-12-15";
export const NOW = "10:00";
/** The grade cut and the absence limit the student record already shows. */
export const GRADE_CUT = 60;
export const ABSENCE_LIMIT = 25;

export type ClassType = "REGULAR" | "PERSONALIZED" | "VIP";
export type Slot = { weekday: number; start: string; end: string };
export type Lesson = { classId: string; date: string; start: string; end: string };
export type HeldLesson = Lesson & { confirmed: boolean };
export type Level = ReturnType<typeof calculateStudentHealth>["level"];

export type Student = {
  id: string;
  name: string;
  classId: string;
  score: number | null;
  level: Level;
  units: [number | null, number | null];
  grade: number | null;
  held: number;
  absent: number;
  openOccurrences: number;
  unattended: number;
};
export type Occurrence = {
  id: string;
  studentId: string;
  studentName: string;
  title: string;
  date: string;
  open: boolean;
  accompanied: boolean;
};
export type ClassRow = {
  id: string;
  type: ClassType;
  stages: string[];
  slots: Slot[];
  students: Student[];
  lessons: HeldLesson[];
  next: Lesson | null;
  score: number | null;
  grade: number | null;
  units: [number | null, number | null];
  /** Absent minutes over held minutes, 0 to 100; null before the first confirmed call. */
  absence: number | null;
};
export type PastClass = { id: string; stage: string; slots: Slot[]; semester: string };
export type Teacher = {
  name: string;
  email: string;
  departure: string | null;
  classes: ClassRow[];
  past: PastClass[];
  occurrences: Occurrence[];
  /** Minutes of the current month, as `teacherMonthlyHours` returns them. */
  month: { planned: number; completed: number };
};

export function studentsOf(teacher: Teacher): Student[] {
  return teacher.classes.flatMap((row) => row.students);
}
export function pendingLessons(row: ClassRow): HeldLesson[] {
  return row.lessons.filter((lesson) => !lesson.confirmed);
}
export function hasNumbers(row: Pick<ClassRow, "score" | "grade" | "absence">): boolean {
  return row.score !== null || row.grade !== null || row.absence !== null;
}
export function absenceOf(student: Student): number | null {
  return student.held > 0 ? (student.absent / student.held) * 100 : null;
}
export function needsCare(student: Student): boolean {
  return student.level === "ATTENTION" || student.level === "PRIORITY";
}

export function mean(values: readonly (number | null)[]): number | null {
  const available = values.filter((value) => value !== null);
  return available.length > 0
    ? available.reduce((sum, value) => sum + value, 0) / available.length
    : null;
}
