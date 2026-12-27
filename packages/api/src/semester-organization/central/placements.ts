import { withRisk, type ShownRisk } from "@lazuli/db/placement-risk";
import type { Prisma } from "@lazuli/db";
import { readNextActiveStageIds } from "@lazuli/db/formation";
import type { OrganizationContext as Context } from "../data.js";
const stageSelect = {
  id: true,
  name: true,
  internalCode: true,
  trackId: true,
  sequence: true,
  status: true,
  deletedAt: true,
  track: { select: { name: true, status: true, deletedAt: true } },
} as const;
const relations = {
  student: { select: { fullName: true, birthDate: true } },
  confirmedBy: { select: { name: true } },
  stage: { select: stageSelect },
  sourceEnrollment: { select: { classId: true, deletedAt: true, exitDate: true } },
  sourceProgress: {
    select: {
      deletedAt: true,
      stage: { select: stageSelect },
      assessment: { select: { decision: true, confirmedAt: true, deletedAt: true } },
    },
  },
  caseEvents: {
    where: { kind: "RISK" },
    select: { riskReason: true, narrative: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
  },
} satisfies Prisma.SemesterPlacementInclude;
export type Row = Prisma.SemesterPlacementGetPayload<{ include: typeof relations }> & {
  risks: ShownRisk[];
};
export async function placementsFor(
  { database }: Context,
  { semesterId, ids }: { semesterId: string; ids?: string[] },
): Promise<Row[]> {
  const rows = await database.semesterPlacement.findMany({
    where: {
      semesterId,
      deletedAt: null,
      student: { deletedAt: null },
      ...(ids ? { id: { in: ids } } : {}),
    },
    include: relations,
    orderBy: [{ student: { fullName: "asc" } }, { id: "asc" }],
  });
  return withRisk(database, rows);
}
export async function lastStages(
  { database }: Context,
  rows: Row[],
): Promise<Map<string, boolean>> {
  const sources = rows.flatMap((row) => {
    const stage = row.sourceProgress?.stage;
    return stage &&
      !row.sourceProgress?.deletedAt &&
      !stage.deletedAt &&
      !stage.track.deletedAt &&
      stage.status === "ACTIVE" &&
      stage.track.status === "ACTIVE"
      ? [stage.id]
      : [];
  });
  const successors = await readNextActiveStageIds(database, [...new Set(sources)]);
  const lastByStage = new Map<string, boolean>();
  for (const [id, next] of successors) lastByStage.set(id, next === null);
  const legacy = rows.flatMap(({ sourceProgress }) => {
    const stage = sourceProgress?.stage;
    return stage?.status === "LEGACY" &&
      !sourceProgress?.deletedAt &&
      !stage.deletedAt &&
      !stage.track.deletedAt
      ? [stage]
      : [];
  });
  if (legacy.length > 0) {
    // For retired stages even a retired successor rules out the end of the track.
    const ends = await database.stage.groupBy({
      by: ["trackId"],
      where: {
        trackId: { in: [...new Set(legacy.map((stage) => stage.trackId))] },
        deletedAt: null,
      },
      _max: { sequence: true },
    });
    const last = new Map(ends.map((end) => [end.trackId, end._max.sequence]));
    for (const stage of legacy) {
      const end = last.get(stage.trackId);
      if (typeof end === "number" && end >= stage.sequence)
        lastByStage.set(stage.id, end === stage.sequence);
    }
  }
  return lastByStage;
}
export function isLast(row: Row, lastByStage: Map<string, boolean>): boolean | null {
  const source = row.sourceProgress;
  if (!source) return null;
  const { assessment, stage } = source;
  // A confirmed repeat stays in the stage, so there is no end of the track to decide yet.
  if (assessment?.decision === "REPEAT" && assessment.confirmedAt && !assessment.deletedAt)
    return false;
  return lastByStage.get(stage.id) ?? null;
}
