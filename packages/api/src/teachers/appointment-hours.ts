import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
const ISO_MONTH_LENGTH = 7;
const MINUTE_MILLISECONDS = 60_000;
type MonthlyHours = { plannedMinutes: number; completedMinutes: number };

const independent = { targetClassSessionId: null } as const;
export function independentTeachingTime(targetClassSessionId: string | null): boolean {
  return targetClassSessionId === independent.targetClassSessionId;
}
export function completedAppointmentMinutes(
  { status, performedMinutes }: { status: string; performedMinutes: number | null },
  planned: number,
): number {
  return status === "ATTENDED" ? (performedMinutes ?? planned) : 0;
}
/** Class-linked appointments share the class slot and must not add teaching time twice. */
export async function teacherAppointmentHours(
  database: Prisma.TransactionClient,
  { teacherIds, now }: { teacherIds: string[]; now: Date },
): Promise<Map<string, MonthlyHours>> {
  const totals = new Map(teacherIds.map((id) => [id, { plannedMinutes: 0, completedMinutes: 0 }]));
  if (teacherIds.length === 0) return totals;
  const from = new Date(saoPauloDateOnly(now).slice(0, ISO_MONTH_LENGTH) + "-01");
  const until = new Date(from);
  until.setUTCMonth(until.getUTCMonth() + 1);
  const appointments = await database.pedagogicalAppointment.findMany({
    where: {
      deletedAt: null,
      teacherId: { in: teacherIds },
      ...independent,
      status: { not: "CANCELLED" },
      date: { gte: from, lt: until },
    },
    select: {
      teacherId: true,
      startTime: true,
      endTime: true,
      status: true,
      performedMinutes: true,
    },
  });
  for (const appointment of appointments) {
    const total = appointment.teacherId ? totals.get(appointment.teacherId) : undefined;
    if (!total) continue;
    const planned =
      (appointment.endTime.getTime() - appointment.startTime.getTime()) / MINUTE_MILLISECONDS;
    total.plannedMinutes += planned;
    total.completedMinutes += completedAppointmentMinutes(appointment, planned);
  }
  return totals;
}
