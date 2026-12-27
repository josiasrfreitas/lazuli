import type { ContinuityMoveInput } from "@lazuli/validators";
import { continuityStageId } from "@lazuli/domain";
import { readNextActiveStageIds } from "@lazuli/db/formation";
import { dateOnly, readSlots } from "../semester-organization/data.js";
import { badRequest, notFound } from "../trpc/errors.js";
import {
  classSelect,
  classSlots,
  classTeacher,
  type ContinuityContext,
  type Study,
} from "./data.js";

type Semester = Study["enrollment"]["class"]["semester"];
type Room = Pick<
  Study["enrollment"]["class"],
  "scheduleType" | "format" | "sharedStageId" | "previousClassId"
> & {
  classId: string | null;
  planId: string | null;
  name: string;
  teacherId: string | null;
  slots: ReturnType<typeof readSlots>;
  opensOn: string;
  semester: Semester;
};
/** The class the student goes to and the stage studied there. */
export type Target = Room & { stage: { id: string; name: string; trackId: string } };

const later = (left: string, right: Date | null): string =>
  right && dateOnly(right) > left ? dateOnly(right) : left;

/** The semester of the target, read before the locks that depend on it. */
export async function targetRoom(
  { database }: Pick<ContinuityContext, "database">,
  target: ContinuityMoveInput["target"],
): Promise<Room> {
  if ("planId" in target) {
    const plan = await database.semesterClassPlan.findFirst({
      where: { id: target.planId, deletedAt: null, closedAt: null },
      include: { semester: true },
    });
    if (!plan) throw notFound("Esta turma planejada não está mais disponível.");
    if (plan.classId) return classRoom({ database }, plan.classId);
    return {
      classId: null,
      planId: plan.id,
      name: plan.name,
      scheduleType: plan.scheduleType,
      format: plan.format,
      sharedStageId: plan.sharedStageId,
      previousClassId: plan.sourceClassId,
      teacherId: plan.teacherId,
      slots: readSlots(plan.slots),
      opensOn: later(dateOnly(plan.semester.startDate), plan.startsOn),
      semester: plan.semester,
    };
  }
  return classRoom({ database }, target.classId);
}

async function classRoom(
  { database }: Pick<ContinuityContext, "database">,
  classId: string,
): Promise<Room> {
  const row = await database.class.findFirst({
    where: { id: classId, deletedAt: null },
    select: { ...classSelect, semesterPlan: { select: { id: true, deletedAt: true } } },
  });
  if (!row) throw notFound("Turma não encontrada.");
  if (row.status !== "ACTIVE") throw badRequest("Esta turma foi arquivada. Escolha outra.");
  return {
    classId: row.id,
    planId: row.semesterPlan?.deletedAt === null ? row.semesterPlan.id : null,
    name: row.portalClassName,
    scheduleType: row.scheduleType,
    format: row.format,
    sharedStageId: row.sharedStageId,
    previousClassId: row.previousClassId,
    teacherId: classTeacher(row).id,
    slots: classSlots(row),
    opensOn: later(dateOnly(row.semester.startDate), row.startDate),
    semester: row.semester,
  };
}

/** Refuses only what cannot be recorded; anything else was a warning on the screen. */
export async function moveTarget(
  { database }: ContinuityContext,
  { room, study, kind }: { room: Room; study: Study; kind: ContinuityMoveInput["kind"] },
): Promise<Target> {
  const following = await readNextActiveStageIds(database, [study.stageId]);
  const stageId =
    room.scheduleType === "PERSONALIZED"
      ? continuityStageId(
          { stageId: study.stageId, nextStageId: following.get(study.stageId) ?? null },
          kind,
        )
      : room.sharedStageId;
  if (!stageId)
    throw badRequest(`${study.stage.name} é o último estágio da trilha. Escolha outra turma.`);
  if (kind === "ADVANCE" && stageId === study.stageId)
    throw badRequest(
      `Esta turma também é de ${study.stage.name}. Escolha repetir o estágio ou só mudar de turma.`,
    );
  if (kind === "REPEAT" && stageId !== study.stageId)
    throw badRequest(`Para repetir, escolha uma turma de ${study.stage.name}.`);
  const stage = await database.stage.findUniqueOrThrow({
    where: { id: stageId },
    select: { id: true, name: true, trackId: true },
  });
  return { ...room, stage };
}
