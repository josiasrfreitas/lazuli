import copyPt from "../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";

export type HomeData = RouterOutputs["teacherWorkspace"]["home"];
export type PendingLesson = RouterOutputs["teacherWorkspace"]["pending"][number];

const dayFormatter = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
export const homeLongDate = (date: string): string =>
  dayFormatter.format(new Date(`${date}T12:00:00Z`));

const hourFormatter = new Intl.DateTimeFormat("pt-BR", {
  hour: "numeric",
  hour12: false,
  timeZone: "America/Sao_Paulo",
});
const MORNING_END = 12;
const AFTERNOON_END = 18;

/** Greeting by the school's clock, not the device's. */
export function greeting(now = new Date()): string {
  const hour = Number(hourFormatter.format(now));
  if (hour < MORNING_END) return copyPt.goodMorning;
  return hour < AFTERNOON_END ? copyPt.goodAfternoon : copyPt.goodNight;
}
