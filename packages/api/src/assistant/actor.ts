import { saoPauloDateOnly } from "@lazuli/domain";
import { semesterLabel } from "./sources/labels.js";
import type { Session } from "./session.js";
import type { Actor } from "./prompt.js";
export async function currentActor(session: Session): Promise<Actor> {
  if (!session.staffUser) throw new Error("Missing session");
  const now = session.now ?? new Date();
  const day = new Date(saoPauloDateOnly(now));
  const period = await session.db.period.findFirst({
    where: { deletedAt: null, startDate: { lte: day }, endDate: { gte: day } },
    orderBy: { endDate: "desc" },
    select: { name: true, startDate: true, endDate: true },
  });
  const semester = period ? semesterLabel(period) : "sem semestre vigente";
  return { now, role: session.staffUser.role, semester };
}
