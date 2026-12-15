import { allocationQueue } from "./queue.js";
import { checkLeadPhone } from "./phone.js";
import { searchIds } from "../search.js";
import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { admissionSaveSchema, admissionListSchema, z } from "@lazuli/validators";
import { badRequest, notFound } from "../trpc/errors.js";
import { databaseSlotToCandidate } from "../teachers/availability.js";

import { loadActiveStage } from "../classes/guards.js";

const ISO_DATE_LENGTH = 10;
const ADMISSION_LOCK_NAMESPACE = 168;
export const dateOnly = (date: Date): string => date.toISOString().slice(0, ISO_DATE_LENGTH);
const candidateInclude = {
  allocationPlan: {
    select: {
      id: true,
      name: true,
      classId: true,
      semesterId: true,
      semester: { select: { startDate: true, endDate: true } },
    },
  },
  stage: { include: { track: { select: { name: true } } } },
  student: { select: { id: true, fullName: true } },
  enrollment: { select: { id: true, classId: true } },
} satisfies Prisma.AdmissionCandidateInclude;
export type AdmissionCandidate = Prisma.AdmissionCandidateGetPayload<{
  include: typeof candidateInclude;
}>;
export async function readCandidate(
  database: Prisma.TransactionClient,
  id: string,
): Promise<AdmissionCandidate> {
  const row = await database.admissionCandidate.findUnique({
    where: { id },
    include: candidateInclude,
  });
  if (!row || row.deletedAt) throw notFound("Lead não encontrado.");
  return row;
}
export async function lockCandidate(database: Prisma.TransactionClient, id: string): Promise<void> {
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`admission:${id}`}, ${ADMISSION_LOCK_NAMESPACE}))`;
}
export function assertAllocatable(
  row: Awaited<ReturnType<typeof readCandidate>>,
  _date: string,
): asserts row is AdmissionCandidate & {
  scheduleType: NonNullable<AdmissionCandidate["scheduleType"]>;
  format: NonNullable<AdmissionCandidate["format"]>;
} {
  if (!row.scheduleType || !row.format)
    throw badRequest("Defina modalidade e formato antes de buscar uma turma.");
  if (row.status !== "WAITING") throw badRequest("Este lead não está aguardando alocação.");
}
export async function saveCandidate(input: {
  database: Prisma.TransactionClient;
  input: z.infer<typeof admissionSaveSchema>;
  recordedById: string;
  now: Date;
}): Promise<{ id: string }> {
  const { database, recordedById } = input;
  const { id, values } = input.input;
  await lockCandidate(database, id);
  await validateCandidateChanges({ database, id, values });
  await checkLeadPhone(database, { id, phone: values.phone });
  const { contactName, source, sourceDetail, ...fields } = values;
  const data = {
    ...fields,
    ...(contactName === undefined ? {} : { contactName }),
    ...(source === undefined
      ? {}
      : { source, sourceDetail: source === "OTHER" ? (sourceDetail ?? null) : null }),
    phone: values.phone || null,
    email: values.email || null,
    recordedById,
  };
  await database.admissionCandidate.upsert({
    where: { id },
    create: { id, ...data },
    update: data,
  });
  return { id };
}

async function validateCandidateChanges({
  database,
  id,
  values,
}: {
  database: Prisma.TransactionClient;
  id: string;
  values: z.infer<typeof admissionSaveSchema>["values"];
}): Promise<void> {
  if (values.stageId) await loadActiveStage({ database, stageId: values.stageId });
  if (
    values.studentId &&
    !(await database.student.findFirst({ where: { id: values.studentId, deletedAt: null } }))
  )
    throw notFound("Aluno não encontrado.");
  const existing = await database.admissionCandidate.findUnique({ where: { id } });
  if (existing && existing.status !== "WAITING")
    throw badRequest("Reabra o lead antes de alterar os dados.");
  if (existing?.englishExperience === "SOME" && values.stageId !== existing.stageId)
    throw badRequest("Registre o estágio no resultado do atendimento de nivelamento.");
}
export async function listCandidates(
  database: Prisma.TransactionClient,
  { input, now }: { input: z.infer<typeof admissionListSchema>; now: Date },
): Promise<{
  rows: AdmissionCandidate[];
  total: number;
  today: string;
  page: number;
  pageSize: number;
  pageCount: number;
}> {
  const today = saoPauloDateOnly(now);
  const matchingIds = await searchIds(database, {
    table: "AdmissionCandidate",
    query: input.search,
  });
  const where: Prisma.AdmissionCandidateWhereInput = {
    ...(input.stageId ? { stageId: input.stageId === "unknown" ? null : input.stageId } : {}),
    deletedAt: null,
    ...(input.unlinkedOnly ? { studentId: null, enrollmentId: null } : {}),
    ...(input.arrivedFrom
      ? { createdAt: { gte: new Date(`${input.arrivedFrom}T00:00:00-03:00`) } }
      : {}),
    ...(input.statuses.length > 0 ? { status: { in: input.statuses } } : {}),
    ...(input.interests.length > 0 ? { interest: { in: input.interests } } : {}),
    ...sourceWhere(input.sources),
    ...(matchingIds === undefined ? {} : { id: matchingIds }),
  };
  if (input.queue) {
    const members = await database.$queryRaw<
      { id: string }[]
    >`select id from (${allocationQueue}) q where queue=${input.queue}`;
    where.AND = { id: { in: members.map((row) => row.id) } };
  }
  const [rows, total] = await Promise.all([
    database.admissionCandidate.findMany({
      where,
      include: candidateInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    }),
    database.admissionCandidate.count({ where }),
  ]);
  return {
    rows,
    total,
    today,
    page: input.page,
    pageSize: input.pageSize,
    pageCount: Math.max(1, Math.ceil(total / input.pageSize)),
  };
}
export async function matchingClasses(
  database: Prisma.TransactionClient,
  { id, date }: { id: string; date: string },
): Promise<ClassMatch[]> {
  const candidate = await readCandidate(database, id);
  assertAllocatable(candidate, date);
  if (!candidate.stageId)
    throw badRequest("Registre o estágio indicado pelo nivelamento antes de buscar turmas.");
  const rows = await database.class.findMany({
    where: matchingWhere(candidate, date),
    include: {
      scheduleSlots: { where: { deletedAt: null } },
      sharedStage: { select: { name: true } },
      semester: { select: { name: true, endDate: true } },
      _count: {
        select: {
          enrollments: {
            where: {
              deletedAt: null,
              entryDate: { lte: new Date(date) },
              OR: [{ exitDate: null }, { exitDate: { gt: new Date(date) } }],
            },
          },
        },
      },
    },
    orderBy: { portalClassName: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.portalClassName,
    stageName: row.sharedStage?.name ?? candidate.stage?.name,
    semester: row.semester.name,
    through: dateOnly(row.semester.endDate),
    scheduleType: row.scheduleType,
    slots: row.scheduleSlots.map((slot) => databaseSlotToCandidate(slot)),
    enrolled: row._count.enrollments,
    capacity: row.capacity,
  }));
}

type ClassMatch = {
  id: string;
  name: string;
  stageName: string | undefined;
  semester: string;
  through: string;
  scheduleType: AdmissionCandidate["scheduleType"];
  slots: ReturnType<typeof databaseSlotToCandidate>[];
  enrolled: number;
  capacity: number;
};
function matchingWhere(
  candidate: AdmissionCandidate & {
    scheduleType: NonNullable<AdmissionCandidate["scheduleType"]>;
    format: NonNullable<AdmissionCandidate["format"]>;
  },
  date: string,
): Prisma.ClassWhereInput {
  return {
    deletedAt: null,
    status: "ACTIVE",
    scheduleType: candidate.scheduleType,
    format: candidate.format,
    ...(candidate.scheduleType === "PERSONALIZED" ? {} : { sharedStageId: candidate.stageId }),
    semester: {
      deletedAt: null,
      startDate: { lte: new Date(date) },
      endDate: { gte: new Date(date) },
    },
  };
}

function sourceWhere(
  sources: z.infer<typeof admissionListSchema>["sources"],
): Prisma.AdmissionCandidateWhereInput {
  if (sources.length === 0) return {};
  const known = sources.filter((source) => source !== "UNSPECIFIED");
  const unspecified = sources.includes("UNSPECIFIED");
  return {
    OR: [
      ...(known.length > 0 ? [{ source: { in: known } }] : []),
      ...(unspecified ? [{ source: null }] : []),
    ],
  };
}
