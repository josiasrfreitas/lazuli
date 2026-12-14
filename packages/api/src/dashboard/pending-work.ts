import { atRisk, resolveSemesterId, saoPauloDateOnly } from "@lazuli/domain";
import {
  readOverdueContracts,
  type OverdueContract,
} from "../finance/internal/overdue-contracts.js";
import { readSemester } from "../semester-organization/queries.js";
import type { Context, StaffUser } from "../trpc/context.js";
import { holdsCapability } from "../trpc/rbac.js";
import { readPendingLessons } from "./home-lessons.js";
import {
  dateOnly,
  HOME_GROUPS,
  HOME_PREVIEW_SIZE,
  homeGroupCapability,
  type HomeGroupKind,
  type HomeItem,
} from "./home-model.js";
import { readHomePending } from "./home-pending.js";

type Scope = { database: Context["db"]; now: Date; staffUser: StaffUser };
type Teacher = Awaited<ReturnType<typeof readPendingLessons>>[number];
type Lesson = Teacher["lessons"][number] & Pick<Teacher, "teacherId" | "teacherName">;
type Formation = { id: string; name: string; semesterId: string };
type Group<K extends string, T> = {
  failed?: true;
  key: K;
  count: number;
  items: T[];
  hasMore: boolean;
};
type PendingGroup =
  | Group<Exclude<HomeGroupKind, "lessons">, HomeItem>
  | Group<"lessons", Lesson>
  | Group<"formation", Formation>
  | Group<"overdue", OverdueContract>;

function preview<K extends string, T>(
  key: K,
  { items: rows, total: count = rows.length }: { items: T[]; total?: number },
): Group<K, T> {
  const items = rows.slice(0, HOME_PREVIEW_SIZE);
  return { key, count, items, hasMore: count > items.length };
}

async function formation(scope: Scope): Promise<Group<"formation", Formation>> {
  const today = saoPauloDateOnly(scope.now);
  const periods = await scope.database.period.findMany({
    where: { deletedAt: null },
    orderBy: { startDate: "desc" },
    select: { id: true, startDate: true, endDate: true },
  });
  const semesterId = resolveSemesterId({ selectedPeriod: "", periods, today });
  const semester = periods.find((period) => period.id === semesterId);
  if (!semester || dateOnly(semester.endDate) < today) return preview("formation", { items: [] });
  const board = await readSemester(scope, semesterId);
  return preview("formation", {
    items: board.plans
      .filter((plan) => atRisk(board, plan))
      .map(({ id, name }) => ({ id, name, semesterId })),
  });
}

async function lessons({ database, now }: Scope): Promise<Group<"lessons", Lesson>> {
  const teachers = await readPendingLessons(database, now);
  const items: Lesson[] = [];
  let count = 0;
  for (const teacher of teachers) {
    count += teacher.lessons.length;
    for (const lesson of teacher.lessons.slice(0, HOME_PREVIEW_SIZE - items.length)) {
      items.push({ ...lesson, teacherId: teacher.teacherId, teacherName: teacher.teacherName });
    }
  }
  return preview("lessons", { items, total: count });
}

/** Isolate each permitted read. Never send a database error or a partial row to the client. */
export async function pendingSource(
  key: PendingGroup["key"],
  read: () => Promise<PendingGroup>,
): Promise<PendingGroup> {
  try {
    return await read();
  } catch {
    return { key, failed: true, count: 0, items: [], hasMore: false };
  }
}

export function readPendingWork(ctx: Context & { staffUser: StaffUser }): Promise<PendingGroup[]> {
  const { db: database, staffUser } = ctx;
  const now = ctx.now ?? new Date();
  const scope = { database, staffUser, now };
  const groups: Promise<PendingGroup>[] = [];
  for (const key of HOME_GROUPS) {
    if (key === "lessons") {
      if (holdsCapability(staffUser, "teacher-performance"))
        groups.push(pendingSource(key, () => lessons(scope)));
      continue;
    }
    const capability = homeGroupCapability(key);
    if (capability && !holdsCapability(staffUser, capability)) continue;
    // The panel counts both recent and historical appointments.
    groups.push(
      pendingSource(key, () =>
        readHomePending(database, {
          kind: key,
          now,
          page: 1,
          pageSize: HOME_PREVIEW_SIZE,
          period: "all",
        }).then((page) => preview(key, page)),
      ),
    );
  }
  groups.push(pendingSource("formation", () => formation(scope)));
  if (holdsCapability(staffUser, "contracts-receivables", "revenue-totals")) {
    groups.push(
      pendingSource("overdue", () =>
        readOverdueContracts(database, now).then((items) => preview("overdue", { items })),
      ),
    );
  }
  return Promise.all(groups);
}
