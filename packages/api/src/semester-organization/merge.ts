import { z } from "@lazuli/validators";
import { badRequest, notFound } from "../trpc/errors.js";
import { applyDecision } from "./central/command.js";
import { assertVersion, lockSemester, type OrganizationContext } from "./data.js";
import { changePlanStatus } from "./lifecycle.js";

export const mergeClassSchema = z
  .object({
    id: z.string().uuid(),
    version: z.number().int().positive(),
    targetId: z.string().uuid(),
    targetVersion: z.number().int().positive(),
  })
  .strict();

/** Closes a class and places everyone who was in it in another one, or changes nothing. */
export async function mergeClass(
  context: OrganizationContext,
  input: z.infer<typeof mergeClassSchema>,
): Promise<{ count: number; reconciliationRequestId: string | null }> {
  const db = context.database;
  const initial = await db.semesterClassPlan.findFirst({
    where: { id: input.id, deletedAt: null, closedAt: null },
    select: { semesterId: true },
  });
  if (!initial) throw notFound("Turma não encontrada.");
  const { semesterId } = initial;
  await lockSemester(context, semesterId);
  const target = await db.semesterClassPlan.findFirst({
    where: { id: input.targetId, semesterId, deletedAt: null, closedAt: null },
  });
  if (!target || target.id === input.id) throw badRequest("Escolha outra turma deste semestre.");
  assertVersion(target.version, input.targetVersion);
  const proposals = await db.semesterPlacement.findMany({
    where: { planId: input.id, deletedAt: null, declinedAt: null },
    select: { id: true },
  });
  const leads = await db.admissionCandidate.findMany({
    where: { allocationPlanId: input.id, status: "WAITING", deletedAt: null },
    select: { id: true },
  });
  const { classId, reconciliationRequestId } = await changePlanStatus(context, {
    id: input.id,
    version: input.version,
    open: false,
  });
  const released = await db.semesterPlacement.findMany({
    where: {
      semesterId,
      planId: null,
      deletedAt: null,
      declinedAt: null,
      classClosurePending: true,
      OR: [
        { id: { in: proposals.map((row) => row.id) } },
        ...(classId ? [{ sourceEnrollment: { classId } }] : []),
      ],
    },
    select: { id: true, version: true },
  });
  if (released.length > 0)
    await applyDecision(context, {
      action: "move",
      semesterId,
      planId: target.id,
      planVersion: target.version,
      selection: released,
    });
  await db.admissionCandidate.updateMany({
    where: {
      id: { in: leads.map((lead) => lead.id) },
      AND: [
        { OR: [{ scheduleType: null }, { scheduleType: target.scheduleType }] },
        { OR: [{ format: null }, { format: target.format }] },
      ],
      ...(target.scheduleType === "PERSONALIZED" ? {} : { stageId: target.sharedStageId }),
    },
    data: { allocationPlanId: target.id },
  });
  return { count: released.length, reconciliationRequestId };
}
