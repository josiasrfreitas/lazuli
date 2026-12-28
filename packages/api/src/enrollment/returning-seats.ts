import type { TransactionClient } from "@lazuli/db";

type Membership = {
  id: string;
  entryDate: Date;
  /** The end it will have once it is back. */
  exitDate: Date | null;
  class: { id: string; portalClassName: string; scheduleType: string; capacity: number };
};
export type FullClass = { className: string; enrolled: number; capacity: number };

/** What brought-back memberships find in their classes: a VIP seat taken, or a class over its size. */
export async function returningSeats(
  database: Pick<TransactionClient, "enrollment">,
  memberships: Membership[],
): Promise<{ vipTaken: string[]; overCapacity: FullClass[] }> {
  const vipTaken: string[] = [];
  const overCapacity: FullClass[] = [];
  for (const { id, entryDate, exitDate, class: schoolClass } of memberships) {
    const others = { classId: schoolClass.id, deletedAt: null, id: { not: id } };
    if (schoolClass.scheduleType === "VIP") {
      const occupied = await database.enrollment.count({
        where: {
          ...others,
          ...(exitDate && { entryDate: { lt: exitDate } }),
          OR: [{ exitDate: null }, { exitDate: { gt: entryDate } }],
        },
      });
      if (occupied > 0) vipTaken.push(schoolClass.portalClassName);
    } else if (!exitDate) {
      const enrolled = 1 + (await database.enrollment.count({ where: { ...others, exitDate } }));
      if (enrolled > schoolClass.capacity)
        overCapacity.push({
          className: schoolClass.portalClassName,
          enrolled,
          capacity: schoolClass.capacity,
        });
    }
  }
  return { vipTaken, overCapacity };
}

export const membershipSelect = {
  id: true,
  entryDate: true,
  exitDate: true,
  class: {
    select: { id: true, portalClassName: true, scheduleType: true, capacity: true, status: true },
  },
} as const;
