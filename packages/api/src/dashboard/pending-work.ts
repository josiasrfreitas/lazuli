import { atRisk, resolveSemesterId, saoPauloDateOnly } from "@lazuli/domain";
import {
  readOverdueContracts,
  withDebtToday,
  type OverdueContractToday,
} from "../finance/index.js";
import { readSemester } from "../semester-organization/queries.js";
import type { Context, StaffUser } from "../trpc/context.js";
import { permittedQueues, type PendingKey } from "./pending-policy.js";
import type { TransactionClient } from "@lazuli/db";
import { readPendingLessons } from "./home-lessons.js";
import { dateOnly, HOME_PREVIEW_SIZE, type HomeGroupKind, type HomeItem } from "./home-model.js";
import { readHomePending } from "./home-pending.js";

type Scope = { database: TransactionClient; take: number; now: Date; staffUser: StaffUser };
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
export type PendingGroup =
  | Group<Exclude<HomeGroupKind, "lessons">, HomeItem>
  | Group<"lessons", Lesson>
  | Group<"formation", Formation>
  | Group<"overdue", OverdueContractToday>;

function preview<K extends string, T>(
  { take, key }: { take: number; key: K },
  { items: rows, total: count = rows.length }: { items: T[]; total?: number },
): Group<K, T> {
  const items = rows.slice(0, take);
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
  if (!semester || dateOnly(semester.endDate) < today)
    return preview({ take: scope.take, key: "formation" }, { items: [] });
  const board = await readSemester(scope, semesterId);
  return preview(
    { take: scope.take, key: "formation" },
    {
      items: board.plans
        .filter((plan) => atRisk(board, plan))
        .map(({ id, name }) => ({ id, name, semesterId })),
    },
  );
}

async function lessons({ database, now, take }: Scope): Promise<Group<"lessons", Lesson>> {
  const teachers = await readPendingLessons(database, now);
  const items: Lesson[] = [];
  let count = 0;
  for (const teacher of teachers) {
    count += teacher.lessons.length;
    for (const lesson of teacher.lessons.slice(0, take - items.length)) {
      items.push({ ...lesson, teacherId: teacher.teacherId, teacherName: teacher.teacherName });
    }
  }
  return preview({ take, key: "lessons" }, { items, total: count });
}

/** The books say who is late and how many; only the few shown are worked out for today. */
async function overdue({
  database,
  now,
  take,
}: Scope): Promise<Group<"overdue", OverdueContractToday>> {
  const rows = await readOverdueContracts(database, now);
  const items = await withDebtToday(database, { rows: rows.slice(0, take), now });
  return preview({ take, key: "overdue" }, { items, total: rows.length });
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

export async function readQueue(scope: Scope, key: PendingKey): Promise<PendingGroup> {
  const { database, now, staffUser, take } = scope;
  if (key === "formation") return formation(scope);
  if (key === "lessons") return lessons(scope);
  if (key === "overdue") return overdue(scope);
  return preview(
    { take, key },
    await readHomePending(database, {
      kind: key,
      staffUserId: staffUser.id,
      now,
      page: 1,
      pageSize: take,
      period: "all",
    }),
  );
}
export function readPendingWork(ctx: Context & { staffUser: StaffUser }): Promise<PendingGroup[]> {
  const scope = {
    database: ctx.db,
    staffUser: ctx.staffUser,
    now: ctx.now ?? new Date(),
    take: HOME_PREVIEW_SIZE,
  };
  return Promise.all(
    permittedQueues(ctx.staffUser).map((key) => pendingSource(key, () => readQueue(scope, key))),
  );
}
