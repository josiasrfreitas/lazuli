import type { TransactionClient } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { EnrollmentExitReason, ProgressEndReason } from "@lazuli/db/prisma";
import { z } from "@lazuli/validators";
import { conflict } from "../trpc/errors.js";
import { membershipSelect, returningSeats } from "./returning-seats.js";

type Database = Pick<
  TransactionClient,
  | "$queryRaw"
  | "admissionCandidate"
  | "enrollment"
  | "enrollmentAction"
  | "pedagogicalProgress"
  | "semesterPlacement"
  | "semesterPlacementRevision"
>;

const id = z.string().uuid();
const day = z.coerce.date().nullable();
const enrollmentSchema = z.object({
  id,
  exitDate: day,
  exitReason: z.nativeEnum(EnrollmentExitReason).nullable(),
  deletedAt: day,
});
const progressSchema = z.object({
  id,
  endDate: day,
  endReason: z.nativeEnum(ProgressEndReason).nullable(),
  deletedAt: day,
});
const actionSchema = z.object({
  id,
  status: z.enum(["SCHEDULED", "APPLIED", "CANCELLED"]),
  cancelledAt: day,
  cancelledById: id.nullable(),
});
const candidateSchema = z.object({
  id,
  status: z.enum(["WAITING", "ENROLLED", "ARCHIVED"]),
  enrollmentId: id.nullable(),
  allocationPendingAt: day,
  allocationPendingReason: z.string().nullable(),
  allocationPlanId: id.nullable(),
});
const placementSchema = z.object({
  id,
  continuity: z.string(),
  publishedAt: day,
  publishedById: id.nullable(),
  enrollmentId: id.nullable(),
  entryActionId: id.nullable(),
  sourceExitActionId: id.nullable(),
});
const imageSchema = z.object({
  enrollments: z.array(enrollmentSchema),
  progress: z.array(progressSchema),
  actions: z.array(actionSchema),
  candidates: z.array(candidateSchema),
  placements: z.array(placementSchema),
});
/** Everything an operation on the student's classes can change, as it was at one moment. */
export type AcademicImage = z.infer<typeof imageSchema>;
export const academicChangeSchema = z.object({
  before: imageSchema,
  after: imageSchema,
  /** Movements the operation recorded, which did not exist before it. */
  createdActionIds: z.array(id),
});
export type AcademicChange = z.infer<typeof academicChangeSchema>;

const columns = <Name extends string>(names: readonly Name[]): Record<Name, true> =>
  Object.fromEntries(names.map((name) => [name, true])) as Record<Name, true>;
const keysOf = <Shape extends z.ZodRawShape>(
  schema: z.ZodObject<Shape>,
): (keyof Shape & string)[] => Object.keys(schema.shape);

/** Removed rows are read too: an entry that will not happen is one of them. */
export async function readAcademicImage(
  database: Database,
  studentId: string,
): Promise<AcademicImage> {
  const orderBy = { id: "asc" } as const;
  const owned = { studentId, deletedAt: {} };
  const enrolled = { enrollment: { studentId }, deletedAt: {} };
  return {
    enrollments: await database.enrollment.findMany({
      where: owned,
      select: columns(keysOf(enrollmentSchema)),
      orderBy,
    }),
    progress: await database.pedagogicalProgress.findMany({
      where: enrolled,
      select: columns(keysOf(progressSchema)),
      orderBy,
    }),
    actions: await database.enrollmentAction.findMany({
      where: enrolled,
      select: columns(keysOf(actionSchema)),
      orderBy,
    }),
    candidates: await database.admissionCandidate.findMany({
      where: { OR: [{ studentId }, { enrollment: { studentId } }], deletedAt: {} },
      select: columns(keysOf(candidateSchema)),
      orderBy,
    }),
    placements: await database.semesterPlacement.findMany({
      where: owned,
      select: columns(keysOf(placementSchema)),
      orderBy,
    }),
  };
}

type Row = { id: string };
const same = (left: Row | undefined, right: Row | undefined): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

/** The rows of `rows` that are not like that in `others`. */
function differing<T extends Row>(rows: T[], others: T[]): T[] {
  const known = new Map(others.map((row) => [row.id, row]));
  return rows.filter((row) => known.has(row.id) && !same(row, known.get(row.id)));
}

const compared = (image: AcademicImage, other: AcademicImage): AcademicImage => ({
  enrollments: differing(image.enrollments, other.enrollments),
  progress: differing(image.progress, other.progress),
  actions: differing(image.actions, other.actions),
  candidates: differing(image.candidates, other.candidates),
  placements: differing(image.placements, other.placements),
});

/** Only what changed between the two moments. */
export function academicChange(before: AcademicImage, after: AcademicImage): AcademicChange {
  const known = new Set(before.actions.map((row) => row.id));
  return {
    before: compared(before, after),
    after: compared(after, before),
    createdActionIds: after.actions.flatMap((row) => (known.has(row.id) ? [] : [row.id])),
  };
}

function assertUntouched(now: AcademicImage, { after }: AcademicChange): void {
  const moved = (Object.keys(after) as (keyof AcademicImage)[]).some((name) =>
    after[name].some(
      (row) =>
        !same(
          now[name].find((found) => found.id === row.id),
          row,
        ),
    ),
  );
  if (moved)
    throw conflict(
      "A turma ou a alocação do próximo semestre deste aluno mudou depois disto, em outra tela. Desfaça essa mudança lá e tente de novo.",
    );
}

/** An archived class takes nobody back, and a VIP one only while its seat is free. */
async function assertSeats(database: Database, { before }: AcademicChange): Promise<void> {
  const returning = before.enrollments.filter((row) => !row.deletedAt);
  const rows = await database.enrollment.findMany({
    where: { id: { in: returning.map((row) => row.id) }, deletedAt: {} },
    select: membershipSelect,
  });
  const archived = rows.filter((row) => row.class.status === "ARCHIVED");
  if (archived.length > 0)
    throw conflict(
      `A turma ${archived.map((row) => row.class.portalClassName).join(", ")} foi arquivada depois, e o aluno não volta para ela. Reative a turma e tente de novo.`,
    );
  const exits = new Map(returning.map((row) => [row.id, row.exitDate]));
  const { vipTaken } = await returningSeats(
    database,
    rows.map((row) => ({ ...row, exitDate: exits.get(row.id) ?? null })),
  );
  if (vipTaken.length > 0)
    throw conflict(
      `A turma VIP ${vipTaken.join(", ")} já está com outro aluno. Tire esse aluno da turma e tente de novo.`,
    );
}

/** A place of the next period is published again as it was, and its history says so. */
async function restorePlacement(
  database: Database,
  { row, by }: { row: AcademicImage["placements"][number]; by: { actorId: string; now: Date } },
): Promise<void> {
  const { id: placementId, ...data } = row;
  const { version, planId, studentId, mode, stageId, sourceProgressId } =
    await database.semesterPlacement.update({
      where: { id: placementId },
      data: { ...data, version: { increment: 1 } },
    });
  await database.semesterPlacementRevision.create({
    data: {
      placementId,
      version,
      action: "PUBLISHED",
      reason: "Encerramento da matrícula desfeito",
      createdAt: by.now,
      recordedById: by.actorId,
      snapshot: {
        planId,
        studentId,
        mode,
        stageId,
        sourceProgressId,
        enrollmentId: row.enrollmentId,
        entryActionId: row.entryActionId,
        sourceExitActionId: row.sourceExitActionId,
        publishedAt: row.publishedAt?.toISOString() ?? null,
      },
    },
  });
}

/**
 * Puts the student's classes back exactly as they were. Refuses when anything of it changed since,
 * so that a later decision is never undone together.
 */
export async function restoreAcademicImage(
  database: Database,
  input: { studentId: string; change: AcademicChange; actorId: string; now: Date },
): Promise<void> {
  const { studentId, change, actorId, now } = input;
  const { before, createdActionIds } = change;
  assertUntouched(await readAcademicImage(database, studentId), change);
  await assertSeats(database, change);
  // Memberships precede their progress, which the database checks against them.
  for (const { id: rowId, ...data } of before.enrollments)
    await database.enrollment.update({ where: { id: rowId }, data });
  for (const { id: rowId, ...data } of before.progress)
    await database.pedagogicalProgress.update({ where: { id: rowId }, data });
  for (const { id: rowId, ...data } of before.actions)
    await database.enrollmentAction.update({ where: { id: rowId }, data });
  await database.enrollmentAction.updateMany({
    where: { id: { in: createdActionIds } },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: actorId },
  });
  for (const { id: rowId, ...data } of before.candidates)
    await database.admissionCandidate.update({ where: { id: rowId }, data });
  for (const row of before.placements)
    await restorePlacement(database, { row, by: { actorId, now } });
  await settleRegistrations(database, [studentId]);
}
