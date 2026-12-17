import { weekdayOf, saoPauloMidnightToInstant } from "@lazuli/domain";
import {
  category,
  dateFields,
  day,
  field,
  limit,
  month,
  SourceError,
  weekdayDisplay,
  weekdayLabels,
  weekdayNames,
  type ReadContext,
} from "./contract.js";

export const calendarFields = {
  data: field("Data", day),
  mes: field("Mês", month),
  dia_semana: field("Dia da semana", {
    ...category(weekdayLabels, weekdayDisplay),
    unit: "weekday",
  }),
};
export function calendarDate(date: string): {
  data: string | null;
  mes: string | null;
  dia_semana: string;
} {
  return { ...dateFields(date), dia_semana: weekdayNames[weekdayOf(date)] };
}
export function dateRange({ from, to }: ReadContext): { gte?: Date; lte?: Date } {
  return { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) };
}
export function complete<T>(rows: T[]): T[] {
  if (rows.length > limit)
    throw new SourceError(
      "Mais de 5000 linhas. Restrinja o período com de e ate.",
      "read_too_many_rows",
    );
  return rows;
}
export const cents = 100;

function midnight(value: string, offset: number): Date {
  const date = new Date(value);
  return saoPauloMidnightToInstant({
    year: date.getUTCFullYear(),
    monthIndex: date.getUTCMonth(),
    day: date.getUTCDate() + offset,
  });
}
export function instantRange({ from, to }: ReadContext): { gte?: Date; lt?: Date } {
  return { ...(from && { gte: midnight(from, 0) }), ...(to && { lt: midnight(to, 1) }) };
}
