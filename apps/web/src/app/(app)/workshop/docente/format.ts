import type { ClassRow, ClassType, Lesson, Slot } from "./model";
import { TODAY } from "./model";

const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const SHORT_DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const DAY_MS = 86_400_000;
const MINUTES = 60;

export const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;
export const decimal = (value: number): string =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const whole = (value: number): string => String(Math.round(value));
export const percent = (value: number): string => `${Math.round(value)}%`;
export const capital = (text: string): string =>
  text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);

export function join(items: readonly string[]): string {
  return new Intl.ListFormat("pt-BR", { type: "conjunction" }).format(items);
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
export function shift(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
export function mondayOf(date: string): string {
  return shift(date, -((weekdayOf(date) + 6) % 7));
}
export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
export function longDate(date: string): string {
  return `${shortDate(date)}/${date.slice(0, 4)}`;
}
export function shortDay(weekday: number): string {
  return SHORT_DAYS[weekday] ?? "";
}
export function dayName(weekday: number): string {
  return DAYS[weekday] ?? "";
}

export function minutesOf(slot: Pick<Slot, "start" | "end">): number {
  const clock = (time: string): number =>
    Number(time.slice(0, 2)) * MINUTES + Number(time.slice(3, 5));
  return clock(slot.end) - clock(slot.start);
}
export function hours(minutes: number): string {
  return `${decimal(minutes / MINUTES)} h`;
}

/** "Terça e quinta, 19:00 às 20:30": days that share a time are said once. */
export function schedule(slots: readonly Slot[]): string {
  const byTime = new Map<string, string[]>();
  for (const slot of slots) {
    const time = `${slot.start} às ${slot.end}`;
    byTime.set(time, [...(byTime.get(time) ?? []), dayName(slot.weekday)]);
  }
  return capital([...byTime].map(([time, days]) => `${join(days)}, ${time}`).join("; "));
}

/** "Hoje, 19:00", "Amanhã, 19:00" or "Sáb 19/12, 10:00". */
export function when(lesson: Lesson): string {
  if (lesson.date === TODAY) return `Hoje, ${lesson.start}`;
  if (lesson.date === shift(TODAY, 1)) return `Amanhã, ${lesson.start}`;
  return `${capital(shortDay(weekdayOf(lesson.date)))} ${shortDate(lesson.date)}, ${lesson.start}`;
}

/** The stage names a class; a PPT group has one per student, so it says how many. */
export function classTitle(row: Pick<ClassRow, "stages">): string {
  const [first] = row.stages;
  if (!first) return "Sem estágio";
  return row.stages.length === 1 ? first : `${row.stages.length} estágios`;
}
export const TYPE_LABEL: Record<ClassType, string> = {
  REGULAR: "Regular",
  PERSONALIZED: "PPT",
  VIP: "VIP",
};
/** One or two students are named; more are counted. */
export function cohort(row: ClassRow): string {
  if (row.students.length > 2) return `${row.students.length} alunos`;
  return join(row.students.map((student) => firstAndLast(student.name)));
}
export function firstAndLast(name: string): string {
  const words = name.split(" ");
  return words.length > 2 ? `${words[0]} ${words.at(-1)}` : name;
}
