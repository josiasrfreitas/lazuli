import { settleRegistrations } from "@lazuli/db/registrations";
import type { Prisma } from "@lazuli/db";
import { lockStudentEnrollment } from "./data.js";
import { dateOnlyUtc } from "./effective-date.js";
import { saoPauloDateOnly } from "@lazuli/domain";

import { badRequest, notFound } from "../trpc/errors.js";

type Database = Pick<
  Prisma.TransactionClient,
  "enrollmentAction" | "enrollment" | "pedagogicalProgress" | "semesterPlacement" | "$queryRaw"
>;

/** Cancellation is a recorded status change; a future entry's rows are soft-deleted. */
export async function cancelScheduledAction(input: {
  database: Database;
  actionId: string;
  staffUserId: string;
  now: Date;
  semesterPlacementId?: string;
}): Promise<{ id: string; status: "CANCELLED" }> {
  const action = await input.database.enrollmentAction.findUnique({
    where: { id: input.actionId },
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      status: true,
      effectiveDate: true,
      enrollment: { select: { studentId: true } },
    },
  });
  if (action === null) throw notFound("Programação não encontrada.");
  if (
    action.status !== "SCHEDULED" ||
    dateOnlyUtc(action.effectiveDate) <= saoPauloDateOnly(input.now)
  ) {
    throw badRequest("A programação só pode ser cancelada antes da data efetiva.");
  }
  await lockStudentEnrollment(input.database, action.enrollment.studentId);
  const linked = await input.database.semesterPlacement.findFirst({
    where: {
      publishedAt: { not: null },
      OR: [{ entryActionId: action.id }, { sourceExitActionId: action.id }],
    },
    select: { id: true },
  });
  if (linked && linked.id !== input.semesterPlacementId)
    throw badRequest(
      "Desfaça esta publicação na organização do próximo semestre para cancelar entrada e saída juntas.",
    );
  const result = await input.database.enrollmentAction.updateMany({
    where: { id: action.id, status: "SCHEDULED" },
    data: { status: "CANCELLED", cancelledAt: input.now, cancelledById: input.staffUserId },
  });
  if (result.count !== 1) throw badRequest("A programação já foi alterada.");
  if (action.kind === "ENTRY" || action.kind === "RETURN") {
    await deleteFutureEnrollment(input.database, {
      enrollmentId: action.enrollmentId,
      now: input.now,
    });
  }
  return { id: action.id, status: "CANCELLED" as const };
}

async function deleteFutureEnrollment(
  database: Database,
  { enrollmentId, now }: { enrollmentId: string; now: Date },
): Promise<void> {
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId, deletedAt: null },
    data: { deletedAt: now },
  });
  const { studentId } = await database.enrollment.update({
    where: { id: enrollmentId },
    data: { deletedAt: now },
    select: { studentId: true },
  });
  await settleRegistrations(database, [studentId]);
}
