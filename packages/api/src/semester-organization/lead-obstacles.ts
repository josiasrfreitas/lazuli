import type { Prisma } from "@lazuli/db";
import { guardianReachable } from "../admissions/guardian.js";
import { latestPlacementQuery, placementConcluded } from "../admissions/placement.js";
import type { OrganizationContext } from "./data.js";

const select = {
  studentId: true,
  stageId: true,
  englishExperience: true,
  contactRole: true,
  student: {
    select: {
      guardian: { select: { fullName: true, phone: true, email: true } },
    },
  },
  visits: {
    ...latestPlacementQuery,
    take: 1,
    select: { status: true, assessment: { select: { stageId: true } } },
  },
} satisfies Prisma.AdmissionCandidateSelect;
type Lead = Prisma.AdmissionCandidateGetPayload<{ select: typeof select }>;
type Proposal = {
  id: string;
  studentId: string;
  stageId: string | null;
  publishedAt: Date | null;
  declinedAt: Date | null;
};

function obstacleOf(lead: Lead, stageId: string | null): string | null {
  if (!lead.stageId || lead.stageId !== stageId || lead.englishExperience === "UNKNOWN")
    return "Confirme a experiência e o estágio no cadastro do lead";
  if (lead.englishExperience === "SOME" && !placementConcluded(lead.visits[0], lead.stageId))
    return "Conclua o nivelamento e registre o estágio antes da matrícula";
  if (lead.contactRole === "GUARDIAN" && !guardianReachable(lead.student?.guardian))
    return "Informe nome e telefone ou e-mail do responsável para matricular o menor";
  return null;
}

/** What each waiting lead still lacks to enroll. It holds that lead, not the rest of the class. */
export async function leadObstacles(
  context: OrganizationContext,
  rows: readonly Proposal[],
): Promise<Map<string, string>> {
  const drafts = rows.filter((row) => !row.publishedAt && !row.declinedAt);
  const leads = await context.database.admissionCandidate.findMany({
    where: {
      studentId: { in: drafts.map((row) => row.studentId) },
      status: "WAITING",
      deletedAt: null,
    },
    select,
    orderBy: { id: "asc" },
  });
  const obstacles = new Map<string, string>();
  for (const row of drafts)
    for (const lead of leads) {
      const obstacle = lead.studentId === row.studentId ? obstacleOf(lead, row.stageId) : null;
      if (obstacle && !obstacles.has(row.id)) obstacles.set(row.id, obstacle);
    }
  return obstacles;
}
