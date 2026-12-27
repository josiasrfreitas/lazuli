import type { Prisma } from "@lazuli/db";
import {
  missingRegistrationDocuments,
  saoPauloDateOnly,
  studentPendingActions,
} from "@lazuli/domain";
import { isMinorInSaoPaulo } from "./date-rules.js";
import { notFound } from "../trpc/errors.js";
import { dateOnlyUtc } from "../enrollment/effective-date.js";

const pendingStudentSelect = {
  id: true,
  fullName: true,
  birthDate: true,
  status: true,
  documentSessions: {
    select: { files: { where: { deletedAt: null }, select: { kind: true } } },
  },
  enrollments: {
    orderBy: { entryDate: "desc" },
    take: 1,
    select: {
      id: true,
      classId: true,
      class: {
        select: {
          portalClassName: true,
          format: true,
          scheduleType: true,
          sharedStage: { select: { id: true, name: true } },
        },
      },
    },
  },
  contracts: { where: { deletedAt: null }, select: { id: true }, take: 1 },
  undatedIntake: { select: { stageId: true } },
  semesterPlacements: {
    take: 1,
    orderBy: { semester: { startDate: "asc" } },
    select: {
      stageId: true,
      planId: true,
      plan: { select: { format: true, scheduleType: true } },
    },
  },
  admissionCandidates: {
    where: { deletedAt: null, status: { not: "ARCHIVED" } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      id: true,
      stageId: true,
      englishExperience: true,
      format: true,
      scheduleType: true,
      visits: {
        where: { kind: "PLACEMENT", deletedAt: null, status: { not: "CANCELLED" } },
        orderBy: [{ date: "desc" }, { startTime: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { status: true, assessment: { select: { stageId: true } } },
      },
    },
  },
} satisfies Prisma.StudentSelect;
type PendingStudent = Prisma.StudentGetPayload<{ select: typeof pendingStudentSelect }>;
type PendingLead = Pick<
  PendingStudent["admissionCandidates"][number],
  "id" | "stageId" | "englishExperience" | "format" | "scheduleType"
>;
type PendingResult = {
  items: ReturnType<typeof studentPendingActions>;
  enrollment: PendingStudent["enrollments"][number] | null;
  contract: PendingStudent["contracts"][number] | null;
  futurePlacement: PendingStudent["semesterPlacements"][number] | null;
  undatedIntake: PendingStudent["undatedIntake"];
  /** The day a new student is set to start. Null for who already studied here. */
  firstEntryOn: string | null;
  lead: PendingLead | null;
};

export function intakeEnrollmentWhere(now: Date): Prisma.EnrollmentWhereInput {
  const today = new Date(saoPauloDateOnly(now));
  return {
    deletedAt: null,
    OR: [{ exitDate: null }, { exitDate: { gt: today } }],
    class: {
      deletedAt: null,
      status: "ACTIVE",
      semester: { deletedAt: null, endDate: { gte: today } },
    },
  };
}

export function pendingRegistrationWhere(
  now: Date,
  kinds: readonly ("class" | "contract")[],
): Prisma.StudentWhereInput {
  if (kinds.length === 0) return {};
  const conditions: Prisma.StudentWhereInput[] = [];
  if (kinds.includes("class")) {
    conditions.push({
      enrollments: { none: intakeEnrollmentWhere(now) },
      undatedIntake: null,
      semesterPlacements: {
        none: {
          deletedAt: null,
          declinedAt: null,
          mode: "ENTRY",
          semester: { deletedAt: null, startDate: { gt: new Date(saoPauloDateOnly(now)) } },
        },
      },
    });
  }
  if (kinds.includes("contract")) conditions.push({ contracts: { none: { deletedAt: null } } });
  return { status: { in: ["ACTIVE", "INTAKE"] }, deletedAt: null, OR: conditions };
}

export async function studentsWithPendingRegistration(
  database: Prisma.TransactionClient,
  options: {
    finance: boolean;
    ids: string[];
    now: Date;
  },
): Promise<Set<string>> {
  const { ids, now } = options;
  if (ids.length === 0) return new Set();

  const rows = await database.student.findMany({
    where: {
      ...pendingRegistrationWhere(now, options.finance ? ["class", "contract"] : ["class"]),
      id: { in: ids },
    },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

export async function readStudentPendingActions(
  database: Prisma.TransactionClient,
  options: {
    finance: boolean;
    id: string;
    now: Date;
  },
): Promise<PendingResult> {
  const { id, now } = options;

  const student = await loadPendingStudent(database, { id, now });
  const lead = student.admissionCandidates[0] ?? null;
  const items = studentPendingActions({
    id: student.id,
    name: student.fullName,
    active: student.status === "ACTIVE" || student.status === "INTAKE",
    hasEnrollment: student.enrollments.length > 0,
    hasContract: student.contracts.length > 0,
    placement: pendingPlacement(lead),
    missingDocuments: missingRegistrationDocuments(
      isMinorInSaoPaulo({ birthDate: student.birthDate, now }),
      student.documentSessions.flatMap((session) => session.files.map((file) => file.kind)),
    ),
  });
  const placementItem = items.find((item) => item.type === "PLACEMENT");
  if (placementItem) updatePlacementAction(placementItem, lead);
  return {
    items: options.finance ? items : items.filter((item) => item.type !== "CONTRACT"),
    enrollment: student.enrollments[0] ?? null,
    contract: options.finance ? (student.contracts[0] ?? null) : null,
    futurePlacement: student.semesterPlacements[0] ?? null,
    undatedIntake: student.undatedIntake,
    firstEntryOn: await firstEntryDay(database, { studentId: student.id, now }),
    lead: lead
      ? {
          id: lead.id,
          stageId: lead.stageId,
          englishExperience: lead.englishExperience,
          format: lead.format,
          scheduleType: lead.scheduleType,
        }
      : null,
  };
}

/** The scheduled enrollment tells it. Without one, the proposal of this semester or the next does. */
async function firstEntryDay(
  database: Prisma.TransactionClient,
  { studentId, now }: { studentId: string; now: Date },
): Promise<string | null> {
  const today = new Date(saoPauloDateOnly(now));
  const enrollment = await database.enrollment.findFirst({
    where: { studentId, deletedAt: null },
    orderBy: { entryDate: "asc" },
    select: { entryDate: true },
  });
  if (enrollment) return enrollment.entryDate > today ? dateOnlyUtc(enrollment.entryDate) : null;
  const placement = await database.semesterPlacement.findFirst({
    where: {
      studentId,
      mode: "ENTRY",
      deletedAt: null,
      declinedAt: null,
      semester: { deletedAt: null, endDate: { gte: today } },
    },
    orderBy: { semester: { startDate: "asc" } },
    select: { effectiveDate: true, semester: { select: { startDate: true } } },
  });
  return placement ? dateOnlyUtc(placement.effectiveDate ?? placement.semester.startDate) : null;
}

function updatePlacementAction(
  item: PendingResult["items"][number],
  lead: PendingStudent["admissionCandidates"][number] | null,
): void {
  const assessment = lead?.visits[0]?.assessment;
  const correctionPending = Boolean(assessment && !assessment.stageId);
  item.title = correctionPending ? "Nivelamento a corrigir" : "Nivelamento pendente";
  item.description = correctionPending
    ? "Corrija a prova e defina o estágio de entrada. Depois, você poderá escolher uma turma para este aluno."
    : "Conclua o nivelamento para definir o estágio de entrada. Depois, você poderá escolher uma turma para este aluno.";
  item.action.label = correctionPending ? "Corrigir nivelamento" : "Abrir nivelamento";
}

function pendingPlacement(
  lead: PendingStudent["admissionCandidates"][number] | null,
): { leadId: string; completed: boolean } | null {
  if (lead?.englishExperience !== "SOME") return null;
  const latest = lead.visits[0];
  return {
    leadId: lead.id,
    completed: Boolean(
      latest?.status === "ATTENDED" &&
      latest.assessment?.stageId &&
      latest.assessment.stageId === lead.stageId,
    ),
  };
}

async function loadPendingStudent(
  database: Prisma.TransactionClient,
  { id, now }: { id: string; now: Date },
): Promise<PendingStudent> {
  const student = await database.student.findFirst({
    where: { id, deletedAt: null },
    select: {
      ...pendingStudentSelect,
      enrollments: { ...pendingStudentSelect.enrollments, where: intakeEnrollmentWhere(now) },
      semesterPlacements: {
        ...pendingStudentSelect.semesterPlacements,
        where: {
          deletedAt: null,
          declinedAt: null,
          mode: "ENTRY",
          semester: { deletedAt: null, startDate: { gt: new Date(saoPauloDateOnly(now)) } },
        },
      },
    },
  });
  if (!student) throw notFound("Aluno não encontrado.");
  return student;
}
