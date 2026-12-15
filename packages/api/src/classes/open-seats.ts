import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";

import { currentEnrollmentWhere } from "./read.js";
import { structuralClassName } from "./read-labels.js";

type OpenClass = { id: string; name: string; occupancy: number; capacity: number };
type OpenSeats = {
  /** Active regular classes of the semester: the total of the list of Turmas with these filters. */
  total: number;
  free: number;
  /** Classes with half of their seats or fewer taken. */
  halfEmpty: number;
  /** The classes with room, the emptiest first. */
  rows: OpenClass[];
};

const HALF = 0.5;
/** As many as the fullest screen draws. */
const ROWS = 16;

const filled = (group: OpenClass): number => group.occupancy / group.capacity;
const free = (group: OpenClass): number => group.capacity - group.occupancy;

/** Every figure covers all the classes; only the rows to draw are cut. */
export function openSeats(classes: readonly OpenClass[]): OpenSeats {
  const open = classes
    .filter((group) => free(group) > 0)
    .toSorted(
      (first, second) =>
        filled(first) - filled(second) ||
        free(second) - free(first) ||
        first.name.localeCompare(second.name, "pt-BR", { numeric: true }) ||
        first.id.localeCompare(second.id),
    );
  let seats = 0;
  for (const group of open) seats += free(group);
  return {
    total: classes.length,
    free: seats,
    halfEmpty: open.filter((group) => filled(group) <= HALF).length,
    rows: open.slice(0, ROWS),
  };
}

export async function readOpenSeats(
  db: Pick<TransactionClient, "class">,
  { semesterId, now }: { semesterId: string; now: Date },
): Promise<OpenSeats> {
  const classes = await db.class.findMany({
    where: { deletedAt: null, semesterId, scheduleType: "REGULAR", status: "ACTIVE" },
    select: {
      id: true,
      capacity: true,
      scheduleType: true,
      format: true,
      sharedStage: { select: { internalCode: true, track: { select: { name: true } } } },
      scheduleSlots: {
        where: { deletedAt: null },
        select: { weekday: true, startTime: true, endTime: true },
        orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
      },
      _count: {
        select: {
          enrollments: { where: currentEnrollmentWhere(new Date(saoPauloDateOnly(now))) },
        },
      },
    },
  });
  return openSeats(
    classes.map((group) => ({
      id: group.id,
      name: structuralClassName(group),
      occupancy: group._count.enrollments,
      capacity: group.capacity,
    })),
  );
}
