import { reachesAll } from "../trpc/rbac.js";
import { searchIds } from "../search.js";
import type { Prisma } from "@lazuli/db";
import type { OccurrenceList, PedagogicalList } from "@lazuli/validators";
import {
  occurrenceInclude,
  interventionInclude,
  occurrenceScope,
  interventionScope,
  followUpInclude,
  loadOccurrence,
  loadIntervention,
  type FollowUpContext,
  type OccurrenceRow,
  type InterventionRow,
  type FollowUpRow,
} from "./data.js";
const PAGE_SIZE = 25;
type FollowUpPage<Row> = { rows: Row[]; total: number; pageSize: number };
export async function listOccurrences(
  context: FollowUpContext,
  input: OccurrenceList,
): Promise<FollowUpPage<OccurrenceRow>> {
  const where: Prisma.PedagogicalOccurrenceWhereInput = {
    AND: [
      occurrenceScope(context),
      occurrenceFilters(input),
      ...(input.search ? [await occurrenceSearch(context, input.search)] : []),
    ],
  };
  // The log reads by when things happened: the lesson date, or the date typed for an
  // out-of-class event. Prisma cannot order by that coalesce, so order the page keys here.
  const keys = await context.database.pedagogicalOccurrence.findMany({
    where,
    select: {
      id: true,
      occurredOn: true,
      createdAt: true,
      classSession: { select: { date: true } },
    },
  });
  const ordered = keys.toSorted(
    (left, right) =>
      eventTime(right) - eventTime(left) ||
      right.createdAt.getTime() - left.createdAt.getTime() ||
      right.id.localeCompare(left.id),
  );
  const pageIds = ordered
    .slice((input.page - 1) * PAGE_SIZE, input.page * PAGE_SIZE)
    .map((row) => row.id);
  const rows = await context.database.pedagogicalOccurrence.findMany({
    where: { id: { in: pageIds } },
    include: occurrenceInclude,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    rows: pageIds.flatMap((id) => byId.get(id) ?? []),
    total: ordered.length,
    pageSize: PAGE_SIZE,
  };
}
function eventTime(row: {
  occurredOn: Date | null;
  createdAt: Date;
  classSession: { date: Date } | null;
}): number {
  return (row.classSession?.date ?? row.occurredOn ?? row.createdAt).getTime();
}
export function occurrenceFilters(
  input: Omit<OccurrenceList, "page" | "search">,
): Prisma.PedagogicalOccurrenceWhereInput {
  const range = {
    ...(input.from ? { gte: new Date(input.from) } : {}),
    ...(input.to ? { lte: new Date(input.to) } : {}),
  };
  return {
    ...(input.studentId ? { studentId: input.studentId } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.classId ? { classSession: { classId: input.classId } } : {}),
    ...(input.from || input.to
      ? {
          OR: [{ classSession: { date: range } }, { classSessionId: null, occurredOn: range }],
        }
      : {}),
  };
}
async function occurrenceSearch(
  context: FollowUpContext,
  search: string,
): Promise<Prisma.PedagogicalOccurrenceWhereInput> {
  const [occurrenceIds, studentIds] = await Promise.all([
    searchIds(context.database, { table: "PedagogicalOccurrence", query: search }),
    searchIds(context.database, { table: "Student", query: search }),
  ]);
  return { OR: [{ id: occurrenceIds ?? {} }, { student: { id: studentIds ?? {} } }] };
}
async function interventionFilter(
  context: FollowUpContext,
  input: PedagogicalList,
): Promise<Prisma.PedagogicalInterventionWhereInput> {
  return {
    AND: [
      interventionScope(context),
      {
        ...(input.studentId ? { studentId: input.studentId } : {}),
        ...(input.search
          ? {
              OR: [
                {
                  id:
                    (await searchIds(context.database, {
                      table: "PedagogicalIntervention",
                      query: input.search,
                    })) ?? {},
                },
                {
                  student: {
                    id:
                      (await searchIds(context.database, {
                        table: "Student",
                        query: input.search,
                      })) ?? {},
                  },
                },
                {
                  responsible: {
                    id:
                      (await searchIds(context.database, { table: "User", query: input.search })) ??
                      {},
                  },
                },
              ],
            }
          : {}),
      },
    ],
  };
}
export async function listInterventions(
  context: FollowUpContext,
  input: PedagogicalList,
): Promise<FollowUpPage<InterventionRow>> {
  const where = await interventionFilter(context, input);
  const [rows, total] = await Promise.all([
    context.database.pedagogicalIntervention.findMany({
      where,
      include: interventionInclude,
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      skip: (input.page - 1) * PAGE_SIZE,
    }),
    context.database.pedagogicalIntervention.count({ where }),
  ]);
  return { rows, total, pageSize: PAGE_SIZE };
}
export async function occurrenceDetail(
  context: FollowUpContext,
  id: string,
): Promise<
  OccurrenceRow & {
    related: OccurrenceRow[];
    interventions: InterventionRow[];
    statusChanges: Array<{
      id: string;
      createdAt: Date;
      fromStatus: OccurrenceRow["status"];
      toStatus: OccurrenceRow["status"];
      conclusion: string | null;
      author: { id: string; name: string };
    }>;
    canEdit: boolean;
    canOrganize: boolean;
  }
> {
  const row = await loadOccurrence(context, id);
  const [statusChanges, relations, interventions] = await Promise.all([
    context.database.occurrenceStatusChange.findMany({
      where: { occurrenceId: id },
      include: { author: { select: { id: true, name: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    occurrenceRelations(context, id),
    context.database.pedagogicalIntervention.findMany({
      where: {
        ...interventionScope(context),
        occurrences: { some: { occurrenceId: id, deletedAt: null } },
      },
      include: interventionInclude,
    }),
  ]);
  return {
    ...row,
    statusChanges,
    related: relations.map((link) => (link.fromId === id ? link.to : link.from)),
    interventions,
    canEdit: reachesAll(context.staffUser) || row.recordedById === context.staffUser.id,
    canOrganize: reachesAll(context.staffUser),
  };
}

function occurrenceRelations(
  context: FollowUpContext,
  id: string,
): Promise<
  Prisma.OccurrenceRelationGetPayload<{
    include: {
      from: { include: typeof occurrenceInclude };
      to: { include: typeof occurrenceInclude };
    };
  }>[]
> {
  return context.database.occurrenceRelation.findMany({
    where: {
      deletedAt: null,
      OR: [
        { fromId: id, to: occurrenceScope(context) },
        { toId: id, from: occurrenceScope(context) },
      ],
    },
    include: { from: { include: occurrenceInclude }, to: { include: occurrenceInclude } },
    orderBy: { createdAt: "asc" },
  });
}
export async function interventionDetail(
  context: FollowUpContext,
  id: string,
): Promise<
  InterventionRow & { occurrences: OccurrenceRow[]; followUps: FollowUpRow[]; canOrganize: boolean }
> {
  const row = await loadIntervention(context, id);
  const [occurrences, followUps] = await Promise.all([
    context.database.pedagogicalOccurrence.findMany({
      where: { deletedAt: null, interventions: { some: { interventionId: id, deletedAt: null } } },
      include: occurrenceInclude,
      orderBy: [{ classSession: { date: "asc" } }, { createdAt: "asc" }],
    }),
    context.database.pedagogicalFollowUp.findMany({
      where: { interventionId: id, deletedAt: null },
      include: followUpInclude,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  return {
    ...row,
    occurrences,
    followUps,
    canOrganize: reachesAll(context.staffUser),
  };
}
export async function studentOccurrences(
  context: FollowUpContext,
  studentId: string,
): Promise<OccurrenceRow[]> {
  return context.database.pedagogicalOccurrence.findMany({
    where: { studentId, ...occurrenceScope(context) },
    include: occurrenceInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export function pendingClassOccurrences(
  context: FollowUpContext,
  classId: string,
): Promise<
  Array<
    Pick<OccurrenceRow, "id" | "title" | "status"> & { student: { id: string; fullName: string } }
  >
> {
  return context.database.pedagogicalOccurrence.findMany({
    where: { ...occurrenceScope(context), classSession: { classId }, status: { not: "CLOSED" } },
    select: {
      id: true,
      title: true,
      status: true,
      student: { select: { id: true, fullName: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

/** Recent reports from lessons of this class, with the existing visibility rules. */
export async function recentClassOccurrences(
  context: FollowUpContext,
  classId: string,
): Promise<OccurrenceRow[]> {
  return context.database.pedagogicalOccurrence.findMany({
    where: { ...occurrenceScope(context), classSession: { classId } },
    include: occurrenceInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 6,
  });
}
