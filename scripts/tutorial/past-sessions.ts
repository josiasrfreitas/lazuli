/**
 * The session generator only creates lessons from today onwards. Tutorial classes that "started"
 * earlier get their past lessons here: one per schedule slot weekday, skipping school closed days.
 * Re-runnable: existing dates are kept.
 */
import type { DatabaseClient } from "../../packages/db/src/client.js";

const WEEKDAY_INDEX: Record<string, number> = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};
const DAY = 86_400_000;

export async function createPastSessions(
  database: DatabaseClient,
  input: { classId: string; fromIso: string; untilIso: string },
): Promise<number> {
  const klass = await database.class.findUniqueOrThrow({
    where: { id: input.classId },
    include: { scheduleSlots: { where: { deletedAt: null } } },
  });
  const closed = new Set(
    (
      await database.schoolClosedDay.findMany({
        where: {
          deletedAt: null,
          date: { gte: new Date(input.fromIso), lte: new Date(input.untilIso) },
        },
        select: { date: true },
      })
    ).map((day) => day.date.toISOString().slice(0, 10)),
  );
  const existing = new Set(
    (
      await database.classSession.findMany({
        where: { classId: input.classId, deletedAt: null },
        select: { date: true, scheduleSlotId: true },
      })
    ).map((session) => `${session.date.toISOString().slice(0, 10)}|${session.scheduleSlotId}`),
  );
  let created = 0;
  for (
    let day = new Date(`${input.fromIso}T00:00:00Z`).getTime();
    day < new Date(`${input.untilIso}T00:00:00Z`).getTime();
    day += DAY
  ) {
    const date = new Date(day);
    const iso = date.toISOString().slice(0, 10);
    if (closed.has(iso)) continue;
    for (const slot of klass.scheduleSlots) {
      if (WEEKDAY_INDEX[slot.weekday] !== date.getUTCDay()) continue;
      if (existing.has(`${iso}|${slot.id}`)) continue;
      await database.classSession.create({
        data: {
          classId: klass.id,
          scheduleSlotId: slot.id,
          usualTeacherId: klass.teacherId,
          date,
          startTime: slot.startTime,
          endTime: slot.endTime,
        },
      });
      created += 1;
    }
  }
  return created;
}
