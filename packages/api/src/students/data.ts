import { profileNote } from "../notes/legacy.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import { documentData, hasDocumentChange } from "./documents.js";
import { currentScholarshipContractWhere } from "./scholarship.js";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { hasEffectiveEnrollment, studentStatusOptions } from "./status-options.js";
import {
  MINOR_GUARDIAN_REQUIRES_CONTACT_MESSAGE,
  MINOR_REQUIRES_GUARDIAN_MESSAGE,
  studentCreateInputSchema,
} from "@lazuli/validators";
import type { studentUpdateContactInputSchema, z } from "@lazuli/validators";

import { badRequest, notFound } from "../trpc/errors.js";
import { isMinorTodayInSaoPaulo } from "./date-rules.js";
import { STUDENT_NOT_FOUND_MESSAGE } from "./errors.js";
import { loadNamesakes } from "./namesakes.js";
import type { StudentProfile } from "./profile.js";
import { toStudentProfile } from "./profile.js";
import {
  createOptionalAddress,
  resolveCreateGuardian,
  resolveStudentAddress,
  resolveUpdateGuardian,
  type StudentDatabase,
} from "./related-records.js";

type StudentCreateInput = z.infer<typeof studentCreateInputSchema>;
type StudentUpdateContactInput = z.infer<typeof studentUpdateContactInputSchema>;

export { searchStudents } from "./search.js";
export type { StudentSearchResult } from "./search.js";

const studentProfileInclude = {
  address: true,
  guardian: { include: { address: true } },
} as const;

export async function readStudentProfile(input: {
  finance: boolean;
  database: StudentDatabase & Pick<TransactionClient, "enrollment">;
  id: string;
  now?: Date;
}): Promise<StudentProfile> {
  const now = input.now ?? new Date();
  const today = new Date(saoPauloDateOnly(now));
  const student = await input.database.student.findUnique({
    where: { id: input.id },
    include: {
      recordsNotes: {
        where: { profileSlot: true, deletedAt: null, subject: "GENERAL" },
        select: { body: true, id: true, version: true },
        take: 1,
      },
      _count: {
        select: {
          recordsNotes: { where: { importedFor: input.id } },
          enrollments: {
            where: {
              deletedAt: null,
              class: { deletedAt: null },
              entryDate: { lte: today },
              OR: [{ exitDate: null }, { exitDate: { gt: today } }],
            },
          },
        },
      },
      ...studentProfileInclude,
      enrollments: {
        where: { deletedAt: null, class: { deletedAt: null, scheduleType: "PERSONALIZED" } },
        select: { id: true },
        take: 1,
      },
      contracts: {
        where: currentScholarshipContractWhere(now),
        select: { id: true },
        take: 1,
      },
    },
  });

  if (student === null) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }

  const started = await hasEffectiveEnrollment(input.database, { studentId: student.id, today });
  const namesakes = await loadNamesakes(input.database, { studentIds: [student.id], now });
  const namesake = namesakes.get(student.id);
  const linked = student.recordsNotes[0];
  const fallback = student._count.recordsNotes === 0 ? student.notes : null;
  const { notes, ...version } = profileFields(linked, fallback);
  return {
    ...toStudentProfile(
      { ...student, notes },
      {
        availableStatuses: studentStatusOptions(student.status, started),
        finance: input.finance,
      },
    ),
    ...version,
    ...(namesake ? { namesake } : {}),
  };
}

function profileFields(
  linked: { id: string; body: string; version: number } | undefined,
  fallback: string | null,
): Pick<StudentProfile, "notes" | "notesVersion" | "profileNoteId"> {
  if (linked)
    return { notes: linked.body || null, notesVersion: linked.version, profileNoteId: linked.id };
  if (fallback) return { notes: fallback, notesVersion: 1, profileNoteId: null };
  return { notes: fallback, notesVersion: 0 };
}

export async function createStudent(input: {
  database: StudentDatabase;
  values: StudentCreateInput;
  authorId: string;
}): Promise<{ id: string }> {
  assertStudentIdentity({
    cpf: input.values.cpf,
    rg: input.values.rg,
    fullName: input.values.fullName,
    documentNumber: input.values.documentNumber,
    documentType: input.values.documentType,
    birthDate: input.values.birthDate,
    phone: input.values.phone,
    email: input.values.email,
  });
  assertCreateGuardianRequirement(input.values);

  const addressId = await createOptionalAddress(input.database, input.values.address);
  const guardianId = await resolveCreateGuardian({
    addressId,
    database: input.database,
    guardian: input.values.guardian,
  });

  await assertMinorGuardianContactRequirement({
    birthDate: input.values.birthDate,
    database: input.database,
    guardianId,
  });

  const student = await input.database.student.create({
    data: {
      ...toStudentCreateData({ addressId, guardianId, values: input.values }),
      ...(input.values.notes
        ? { recordsNotes: { create: profileNote(input.values.notes, input.authorId) } }
        : {}),
    },
  });

  return { id: student.id };
}

export async function updateStudentContact(input: {
  database: StudentDatabase;
  id: string;
  values: StudentUpdateContactInput;
}): Promise<{ id: string }> {
  const student = await loadStudentForUpdate(input.database, input.id);
  const documents = documentData(input.values, student);
  assertStudentIdentity({
    fullName: input.values.fullName ?? student.fullName,
    documentNumber: documents.documentNumber,
    documentType: documents.documentType,
    birthDate: input.values.birthDate === undefined ? student.birthDate : input.values.birthDate,
    phone: input.values.phone === undefined ? student.phone : input.values.phone,
    email: input.values.email === undefined ? student.email : input.values.email,
  });
  const addressId = await resolveStudentAddress({
    address: input.values.address,
    database: input.database,
    existingAddressId: student.addressId,
  });
  const effectiveAddressId = addressId === undefined ? student.addressId : addressId;
  const guardianId = await resolveUpdateGuardian({
    addressId: effectiveAddressId,
    database: input.database,
    existingGuardianId: student.guardianId,
    guardian: input.values.guardian,
  });

  assertUpdateGuardianRequirement({ guardianId, student, values: input.values });
  await assertMinorGuardianContactRequirement({
    birthDate: input.values.birthDate === undefined ? student.birthDate : input.values.birthDate,
    database: input.database,
    guardianId: guardianId === undefined ? student.guardianId : guardianId,
  });

  await input.database.student.update({
    where: { id: input.id },
    data: {
      ...toStudentUpdateData({ addressId, guardianId, values: input.values }),
      ...(hasDocumentChange(input.values) ? documents : {}),
    },
  });

  return { id: input.id };
}

function toStudentCreateData(input: {
  addressId: string | null;
  guardianId: string | null;
  values: StudentCreateInput;
}): Prisma.StudentUncheckedCreateInput {
  return {
    addressId: input.addressId,
    birthDate: input.values.birthDate ?? null,
    ...documentData(input.values),
    email: input.values.email ?? null,
    fullName: input.values.fullName,
    guardianId: input.guardianId,
    phone: input.values.phone ?? null,
    status: input.values.status ?? "INTAKE",
  };
}

function toStudentUpdateData(input: {
  addressId: string | null | undefined;
  guardianId: string | null | undefined;
  values: StudentUpdateContactInput;
}): Prisma.StudentUncheckedUpdateInput {
  const data: Prisma.StudentUncheckedUpdateInput = {};

  if (input.addressId !== undefined) data.addressId = input.addressId;
  if (input.values.birthDate !== undefined) data.birthDate = input.values.birthDate;
  if (input.values.email !== undefined) data.email = input.values.email;
  if (input.values.fullName !== undefined) data.fullName = input.values.fullName;
  if (input.guardianId !== undefined) data.guardianId = input.guardianId;
  if (input.values.phone !== undefined) data.phone = input.values.phone;

  return data;
}

async function loadStudentForUpdate(
  database: StudentDatabase,
  id: string,
): Promise<
  Pick<
    Prisma.StudentGetPayload<Prisma.StudentDefaultArgs>,
    | "additionalRg"
    | "addressId"
    | "birthDate"
    | "guardianId"
    | "fullName"
    | "documentType"
    | "documentNumber"
    | "phone"
    | "email"
  >
> {
  const student = await database.student.findUnique({
    where: { id },
    select: {
      additionalRg: true,
      addressId: true,
      birthDate: true,
      guardianId: true,
      fullName: true,
      documentNumber: true,
      documentType: true,
      phone: true,
      email: true,
    },
  });

  if (student === null) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }

  return student;
}

function assertCreateGuardianRequirement(values: StudentCreateInput): void {
  if (isMinorTodayInSaoPaulo(values.birthDate) && values.guardian === undefined) {
    throw badRequest(MINOR_REQUIRES_GUARDIAN_MESSAGE);
  }
}

function assertUpdateGuardianRequirement(input: {
  guardianId: string | null | undefined;
  student: { birthDate: Date | null; guardianId: string | null };
  values: StudentUpdateContactInput;
}): void {
  const birthDate =
    input.values.birthDate === undefined ? input.student.birthDate : input.values.birthDate;
  const guardianId = input.guardianId === undefined ? input.student.guardianId : input.guardianId;

  if (isMinorTodayInSaoPaulo(birthDate) && guardianId === null) {
    throw badRequest(MINOR_REQUIRES_GUARDIAN_MESSAGE);
  }
}

async function assertMinorGuardianContactRequirement(input: {
  birthDate: Date | null | undefined;
  database: StudentDatabase;
  guardianId: string | null;
}): Promise<void> {
  if (input.guardianId === null) {
    return;
  }

  const guardian = await input.database.guardian.findUnique({
    where: { id: input.guardianId },
    select: { email: true, phone: true, documentType: true, documentNumber: true },
  });

  if (guardian && !hasGuardianDocument(guardian)) {
    throw badRequest("Informe o CPF ou RG do responsável.");
  }
  if (guardian === null || (!guardian.email?.trim() && !guardian.phone?.trim())) {
    throw badRequest(MINOR_GUARDIAN_REQUIRES_CONTACT_MESSAGE);
  }
}

function assertStudentIdentity(
  values: Pick<
    StudentCreateInput,
    "fullName" | "cpf" | "rg" | "documentNumber" | "documentType" | "birthDate" | "phone" | "email"
  >,
): void {
  const parsed = studentCreateInputSchema.safeParse(values);
  if (!parsed.success)
    throw badRequest(parsed.error.issues[0]?.message ?? "Complete os dados obrigatórios do aluno.");
}

function hasGuardianDocument(guardian: {
  documentType: string | null;
  documentNumber: string | null;
}): boolean {
  return Boolean(guardian.documentType && guardian.documentNumber?.trim());
}
