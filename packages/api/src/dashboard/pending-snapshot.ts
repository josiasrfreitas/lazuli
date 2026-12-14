import type { TransactionClient } from "@lazuli/db";
import {
  saoPauloDateOnly,
  URGENCY_LIMITS as limits,
  tier,
  healthTone,
  documentsTone,
  departureTone,
  occurrenceTone,
  renewalTone,
  type UrgencyTier,
  type TierBounds,
} from "@lazuli/domain";
import type { StaffUser } from "../trpc/context.js";
import { pendingFields, type HomeItem, type HomeGroupKind } from "./home-model.js";
import { pendingLabels, permittedQueues } from "./pending-policy.js";
import { readQueue, type PendingGroup } from "./pending-work.js";

const urgency = {
  critical: "Crítica",
  attention: "Atenção",
  info: "Informativa",
  calm: "Tranquila",
} as const;
export type PendingItem = {
  grupo: string;
  vencimento_mes?: string | undefined;
  urgencia: (typeof urgency)[UrgencyTier];
  days: number | null;
  student_id?: string | null | undefined;
  teacher_id?: string | null | undefined;
  class_id?: string | undefined;
  stage_id?: string | null | undefined;
};
const ALL_ROWS = 2_147_483_647;
const DAY_MS = 86_400_000;
const MONTH_LENGTH = 7;
type Timing = [UrgencyTier, number | null];
type Clock = { today: string; item: HomeItem; days: number | null; delta: number | null };
const waiting =
  (bounds: TierBounds) =>
  ({ days }: Clock): Timing => [days === null ? "calm" : tier(days, bounds), days];
const timingRules: Partial<Record<HomeGroupKind, (clock: Clock) => Timing>> = {
  occurrences: ({ item, days }) => [
    occurrenceTone({ oldestOpen: !!item[pendingFields]?.open, oldestDays: days ?? 0 }),
    days,
  ],
  health: ({ item, today }) => {
    const { score, observing, opened } = item[pendingFields]!;
    return [
      healthTone({ score: score!, observing: !!observing }),
      opened ? (Date.parse(today) - Date.parse(opened)) / DAY_MS : null,
    ];
  },
  coverage: ({ delta }) => [departureTone(delta === null ? null : -delta), null],
  planning: () => ["info", null],
  appointments: waiting(limits.appointments),
  renewals: ({ delta }) => [delta === null ? "calm" : renewalTone(-delta), null],
  contracts: waiting(limits.contractWaiting),
  nextClass: waiting(limits.classWaiting),
  students: waiting(limits.classWaiting),
  allocation: waiting(limits.classWaiting),
  documents: ({ item }) => [documentsTone(item.missingDocuments?.length ?? 0), null],
};
function timing(key: HomeGroupKind, { item, today }: Pick<Clock, "item" | "today">): Timing {
  const delta = item.date ? (Date.parse(today) - Date.parse(item.date)) / DAY_MS : null;
  const days = item.ageDays ?? (delta === null ? null : Math.max(0, delta));
  return timingRules[key]?.({ item, today, delta, days }) ?? ["calm", null];
}
function items(group: PendingGroup, today: string): PendingItem[] {
  const grupo = pendingLabels[group.key];
  switch (group.key) {
    case "formation": {
      return group.items.map(() => ({ grupo, urgencia: urgency.info, days: null }));
    }
    case "lessons": {
      return group.items.map((row) => ({
        grupo,
        urgencia: urgency[tier(row.ageDays, limits.lessons)],
        days: row.ageDays,
        teacher_id: row.teacherId,
        class_id: row.classId,
      }));
    }
    case "overdue": {
      return group.items.map((row) => ({
        grupo,
        urgencia: urgency[tier(row.overdueDays, limits.overdue)],
        days: row.overdueDays,
        student_id: row.studentId,
      }));
    }
    default: {
      return group.items.map((item) => {
        const [tone, days] = timing(group.key, { item, today });
        let student = item[pendingFields]?.studentId;
        if (["health", "documents", "materials", "contracts", "students"].includes(group.key))
          student = item.id;
        if (item.action.kind === "appointment") student = item.action.studentId;
        return {
          grupo,
          vencimento_mes: group.key === "renewals" ? item.date?.slice(0, MONTH_LENGTH) : undefined,
          urgencia: urgency[tone],
          days,
          student_id: student,
          class_id: item[pendingFields]?.classId,
          stage_id: item[pendingFields]?.stageId,
          teacher_id: item[pendingFields]?.teacherId,
        };
      });
    }
  }
}
export type PendingSnapshot = {
  rows: PendingItem[];
  unavailable: string[];
  restricted: string[];
  filtered: string[];
};
// Within a single read-only transaction each failed statement must be rolled back
// before another queue can run. Savepoints therefore run sequentially.
export async function readPendingSnapshot(
  database: TransactionClient,
  { staffUser, now, target }: { staffUser: StaffUser; now: Date; target: string | undefined },
): Promise<PendingSnapshot> {
  const rows: PendingItem[] = [];
  const unavailable: string[] = [];
  const today = saoPauloDateOnly(now);
  const permitted = permittedQueues(staffUser);
  const allowed = new Set<string>(permitted.map((key) => pendingLabels[key]));
  const restricted = Object.values(pendingLabels).filter((label) => !allowed.has(label));
  const filtered = target ? [...allowed].filter((label) => label !== target) : [];
  const keys = permitted.filter((key) => !target || pendingLabels[key] === target);
  if (keys.length === 0) throw new Error("Consulta indisponível.");
  for (const key of keys) {
    await database.$executeRaw`SAVEPOINT pending_queue`;
    try {
      const group = await readQueue({ database, staffUser, now, take: ALL_ROWS }, key);
      if (group.hasMore) throw new Error("Fila incompleta");
      for (const item of items(group, today)) rows.push(item);
    } catch {
      await database.$executeRaw`ROLLBACK TO SAVEPOINT pending_queue`;
      unavailable.push(pendingLabels[key]);
    }
    await database.$executeRaw`RELEASE SAVEPOINT pending_queue`;
  }
  if (unavailable.length === keys.length) throw new Error("Consulta indisponível.");
  return { rows, unavailable, restricted, filtered };
}
