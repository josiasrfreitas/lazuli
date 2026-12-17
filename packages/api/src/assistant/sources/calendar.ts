import { AcademicInterruptionKind } from "@lazuli/db/prisma";
import { saoPauloDateOnly, saoPauloMidnightToInstant } from "@lazuli/domain";
import { dateOnly } from "../../class-records/data.js";
import { category, day, field, label, limit, type Source } from "./contract.js";
import { dateRange } from "./grades.js";
import { semesterLabel } from "./labels.js";
import { eventColumns, eventDate, checkSize } from "./makeups.js";

function midnight(date: Date, offset: number): Date {
  return saoPauloMidnightToInstant({
    year: date.getUTCFullYear(),
    monthIndex: date.getUTCMonth(),
    day: date.getUTCDate() + offset,
  });
}
const types = [
  ...Object.values(AcademicInterruptionKind),
  "fechado",
  "evento",
  "semestre",
] as const;
export const calendar: Source = {
  key: "lista_calendario",
  subject: "calendário escolar",
  example: "tipo=HOLIDAY",
  meaning:
    "Dia fechado, semestre, interrupção (HOLIDAY para feriado) ou evento, pela data inicial.",
  date: { column: "data", basis: "event", meaning: "Início no calendário da escola." },
  paths: ["calendar.academic.year"],
  capabilities: [],
  columns: {
    ...eventColumns,
    fim: field("Fim", day),
    tipo: field(
      "Tipo",
      category(types, {
        HOLIDAY: "Feriado",
        RECESS: "Recesso",
        MAINTENANCE: "Manutenção",
        OTHER: "Outro",
        fechado: "Dia fechado",
        evento: "Evento",
        semestre: "Semestre",
      }),
    ),
    semestre: field("Semestre", label),
  },
  async query(context) {
    const { tx } = context;
    const range = dateRange(context);
    const startsAt = {
      ...(range.gte ? { gte: midnight(range.gte, 0) } : {}),
      ...(range.lte ? { lt: midnight(range.lte, 1) } : {}),
    };
    const closed = await tx.schoolClosedDay.findMany({
      where: { deletedAt: null, date: range },
      select: { date: true },
      take: limit + 1,
    });
    let count = closed.length;
    checkSize(count);
    const breaks = await tx.academicInterruption.findMany({
      where: { deletedAt: null, fromDate: range },
      select: { fromDate: true, throughDate: true, kind: true },
      take: limit + 1 - count,
    });
    count += breaks.length;
    checkSize(count);
    const events = await tx.academicEvent.findMany({
      where: { deletedAt: null, startsAt },
      select: { startsAt: true, endsAt: true },
      take: limit + 1 - count,
    });
    count += events.length;
    checkSize(count);
    const periods = await tx.period.findMany({
      where: { deletedAt: null, startDate: range },
      select: { startDate: true, endDate: true, name: true },
      orderBy: { startDate: "desc" },
      take: limit + 1 - count,
    });
    checkSize(count + periods.length);
    return [
      ...closed.map((row) => ({
        ...eventDate(dateOnly(row.date)),
        fim: dateOnly(row.date),
        tipo: "fechado",
        semestre: null,
      })),
      ...breaks.map((row) => ({
        ...eventDate(dateOnly(row.fromDate)),
        fim: dateOnly(row.throughDate),
        tipo: row.kind,
        semestre: null,
      })),
      ...events.map((row) => ({
        ...eventDate(saoPauloDateOnly(row.startsAt)),
        fim: saoPauloDateOnly(row.endsAt),
        tipo: "evento",
        semestre: null,
      })),
      ...periods.map((row) => ({
        ...eventDate(dateOnly(row.startDate)),
        fim: dateOnly(row.endDate),
        tipo: "semestre",
        semestre: semesterLabel(row),
      })),
    ];
  },
};
