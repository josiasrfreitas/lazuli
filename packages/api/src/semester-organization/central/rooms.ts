import { CLASS_REFERENCE_CAPACITY } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import type { Person } from "./people.js";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { dateOnly, readSlots, type OrganizationContext } from "../data.js";
type Context = OrganizationContext;

type Plan = Prisma.SemesterClassPlanGetPayload<Prisma.SemesterClassPlanDefaultArgs>;
export type Room = Pick<
  Plan,
  "id" | "version" | "name" | "classId" | "sourceClassId" | "format" | "scheduleType"
> & {
  stageId: string | null;
  stage: string | null;
  teacher: string | null;
  slots: ReturnType<typeof readSlots>;
  startsOn: string | null;
  capacity: number;
};
export type Summary = Room & {
  gaps: string[];
  taken: number;
  vacant: number;
  certain: number;
  belowMinimum: boolean;
  missing: number;
  noteCount: number;
};
export async function roomsFor({ database }: Context, semesterId: string): Promise<Room[]> {
  const plans = await database.semesterClassPlan.findMany({
    where: { semesterId, closedAt: null, deletedAt: null },
    select: {
      id: true,
      name: true,
      version: true,
      classId: true,
      sourceClassId: true,
      sharedStageId: true,
      scheduleType: true,
      format: true,
      slots: true,
      startsOn: true,
      teacher: { select: { name: true, deletedAt: true } },
      class: { select: { capacity: true, deletedAt: true, status: true } },
      sharedStage: { select: { name: true } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return plans
    .filter(
      (plan) => !plan.classId || (plan.class?.deletedAt === null && plan.class.status === "ACTIVE"),
    )
    .map((plan) => ({
      id: plan.id,
      version: plan.version,
      name: plan.name,
      classId: plan.classId,
      sourceClassId: plan.sourceClassId,
      stageId: plan.sharedStageId,
      stage: plan.sharedStage?.name ?? null,
      format: plan.format,
      scheduleType: plan.scheduleType,
      teacher: plan.teacher?.deletedAt === null ? plan.teacher.name : null,
      slots: readSlots(plan.slots),
      startsOn: plan.startsOn ? dateOnly(plan.startsOn) : null,
      capacity:
        plan.scheduleType === "VIP" ? 1 : (plan.class?.capacity ?? CLASS_REFERENCE_CAPACITY),
    }));
}

export async function physicalSeats(
  ctx: Context,
  { rooms, start }: { rooms: Room[]; start: Date },
): Promise<Map<string, Set<string>>> {
  const plans = new Map(
    rooms.flatMap((room) => (room.classId ? [[room.classId, room.id] as const] : [])),
  );
  const result = new Map<string, Set<string>>();
  if (plans.size === 0) return result;
  const links = await ctx.database.enrollment.findMany({
    where: {
      ...enrolledOn(start),
      classId: { in: [...plans.keys()] },
      student: { deletedAt: null },
    },
    select: { classId: true, studentId: true },
  });
  for (const link of links) {
    const id = plans.get(link.classId)!;
    const members = result.get(id) ?? new Set<string>();
    members.add(link.studentId);
    result.set(id, members);
  }
  return result;
}

export function summarizeRooms(
  rooms: Room[],
  {
    people,
    physical,
    minimum,
    counts,
  }: {
    people: Person[];
    physical: Map<string, Set<string>>;
    minimum: number;
    counts: Map<string | null, number>;
  },
): Summary[] {
  const grouped = new Map<string | null, typeof people>();
  for (const person of people) {
    const group = grouped.get(person.roomId) ?? [];
    group.push(person);
    grouped.set(person.roomId, group);
  }
  return rooms.map((room) => {
    const seats = grouped.get(room.id) ?? [];
    const taken = new Set([
      ...(physical.get(room.id) ?? []),
      ...seats
        .filter((person) => !person.exit && person.finishing !== "done")
        .map((person) => person.studentId),
    ]).size;
    const certain = seats.filter(
      (person) =>
        !person.exit &&
        !person.finishing &&
        (person.confirmation ||
          person.entry?.state === "ready" ||
          (!person.entry && person.gaps.length === 0 && person.hold.length === 0)),
    ).length;
    return {
      ...room,
      gaps: [
        ...(room.teacher ? [] : ["Docente a definir"]),
        ...(room.slots.length === 0 ? ["Horário a definir"] : []),
        ...(room.startsOn ? [] : ["Início a definir"]),
      ],
      taken,
      vacant: Math.max(0, room.capacity - taken),
      certain,
      belowMinimum: certain < minimum,
      missing: new Set(
        seats.filter((person) => person.gaps.length).map((person) => person.studentId),
      ).size,
      noteCount: (counts.get(room.id) ?? 0) + (room.classId ? (counts.get(room.classId) ?? 0) : 0),
    };
  });
}
