/**
 * Capítulo 8 (formação de turmas e rematrícula), adaptado de `seed-rematricula-demo.ts`.
 *
 *   node --import tsx scripts/tutorial/seed-rematricula.ts
 *
 * Requer `seed-equipe.ts` e um próximo período já cadastrado. Cria uma docente fictícia,
 * duas turmas T1 no período vigente (noite e sábado) com 13 alunos fictícios, chamadas
 * registradas pelo comando da tela, notas dos dois blocos e contratos pela API financeira.
 * Depois executa o mesmo comando do botão "Preparar turmas" para o próximo período, que só
 * acrescenta o que falta, e registra uma mudança para o sábado e um pedido de troca de turma.
 * O risco de saída e a rematrícula são feitos pela interface durante a gravação.
 */
import { randomUUID } from "node:crypto";
import type { ClassCreateInput } from "@lazuli/validators";
import type { TransactionClient } from "../../packages/db/src/client.js";
import { createClass } from "../../packages/api/src/classes/data.js";
import { requestSessionGeneration } from "../../packages/api/src/session-generation/requests.js";
import { saveClassRecord } from "../../packages/api/src/class-records/write.js";
import { finance } from "../../packages/api/src/finance/index.js";
import { readMaterialPrice } from "../../packages/api/src/finance/internal/settings.js";
import { prepareSemester } from "../../packages/api/src/semester-organization/prepare.js";
import { savePlacement } from "../../packages/api/src/semester-organization/write.js";
import { saveContinuity } from "../../packages/api/src/semester-organization/lifecycle.js";
import type { OrganizationContext } from "../../packages/api/src/semester-organization/data.js";
import { processSessionGeneration } from "../../packages/worker-handlers/src/sessions/process-generation.js";
import { stagingDatabase, TUTORIAL_ADMIN } from "./staging-guard.js";
import { createPastSessions } from "./past-sessions.js";

const TEACHER = { email: "tutorial.professora@lazuli.local", name: "Paula Siqueira" } as const;
type ClassKey = "noite" | "sabado";
type ContractKind = "renewed" | "renewedNoMaterial" | "expiring" | "earlyEnd";
type StudentSeed = {
  name: string;
  birth: string;
  classKey: ClassKey;
  contract: ContractKind;
  attendancePct: number;
  grades: [number, number];
};
const CLASSES: Record<ClassKey, ClassCreateInput["slots"]> = {
  noite: (["TUESDAY", "THURSDAY"] as const).map((weekday) => ({
    weekday,
    startTime: "18:00",
    endTime: "19:00",
  })),
  sabado: [{ weekday: "SATURDAY", startTime: "09:00", endTime: "11:00" }],
};
const s = (
  name: string,
  birth: string,
  classKey: ClassKey,
  contract: ContractKind,
  attendancePct = 92,
  grades: [number, number] = [78, 84],
): StudentSeed => ({ name, birth, classKey, contract, attendancePct, grades });
const STUDENTS: StudentSeed[] = [
  s("Mariana Albuquerque", "1994-03-11", "noite", "renewed", 96, [82, 88]),
  s("Thiago Nascimento", "1999-07-02", "noite", "renewed", 92, [75, 80]),
  s("Beatriz Carvalho", "2001-10-23", "noite", "renewed", 90, [70, 77]),
  s("Rodrigo Pacheco", "1990-01-30", "noite", "expiring", 94, [80, 85]),
  s("Juliana Moreira", "1997-05-17", "noite", "earlyEnd", 88, [72, 76]),
  s("Felipe Andrade", "1993-12-04", "noite", "renewedNoMaterial", 91, [79, 81]),
  s("Larissa Teixeira", "2000-08-09", "noite", "renewed", 95, [86, 90]),
  s("Bruno Cavalcanti", "1992-03-03", "noite", "renewed", 89, [50, 54]),
  s("Letícia Ramos", "2003-07-29", "noite", "renewed", 62, [74, 79]),
  s("Gustavo Ribeiro", "1988-04-21", "sabado", "renewed"),
  s("Camila Fontoura", "1996-09-14", "sabado", "expiring"),
  s("Pedro Henrique Lima", "2002-02-27", "sabado", "renewed"),
  s("Henrique Moura", "1995-11-08", "sabado", "renewed"),
];
const MOVES_TO_SATURDAY = "Larissa Teixeira";
const ASKS_FOR_CHANGE = "Henrique Moura";
const COMPETENCES = ["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const;
const MONTHLY_CENTS = 42_000;

const database = stagingDatabase();
const now = new Date();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
const date = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const iso = (value: Date): string => value.toISOString().slice(0, 10);
const plusDays = (value: string, days: number): string =>
  iso(new Date(date(value).getTime() + days * 86_400_000));

try {
  if (await database.student.count({ where: { fullName: { in: STUDENTS.map((x) => x.name) } } })) {
    console.log("Os alunos do cenário já existem; só completo as aulas passadas.");
  } else {
    await seed();
  }
  await backfillAttendance();
} finally {
  await database.$disconnect();
}

async function seed(): Promise<void> {
  const admin = await database.user.findUniqueOrThrow({
    where: { email: TUTORIAL_ADMIN.email },
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  const teacher = await database.user.upsert({
    where: { email: TEACHER.email },
    create: {
      ...TEACHER,
      role: "TEACHER",
      emailVerified: true,
      employeeProfile: { create: { area: "PEDAGOGY", jobTitle: "Professora" } },
      teacherProfile: { create: { weeklyHours: 20 } },
    },
    update: {},
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  const source = await database.period.findFirstOrThrow({
    where: { deletedAt: null, startDate: { lte: date(today) }, endDate: { gte: date(today) } },
  });
  const next = await database.period.findFirstOrThrow({
    where: { deletedAt: null, startDate: { gt: source.endDate } },
    orderBy: { startDate: "asc" },
  });
  const stage = await database.stage.findFirstOrThrow({
    where: { internalCode: "T1", deletedAt: null, track: { name: "Adultos / English Main" } },
  });
  const nextStage = await database.stage.findFirstOrThrow({
    where: { trackId: stage.trackId, sequence: { gt: stage.sequence }, deletedAt: null },
    orderBy: { sequence: "asc" },
  });
  const prices = (await readMaterialPrice(database as never))?.adult;
  if (!prices) throw new Error("Configurações financeiras ausentes.");
  const classStart = iso(source.startDate);

  for (const key of Object.keys(CLASSES) as ClassKey[]) {
    const { classId, requestId } = await database.$transaction(async (tx) => {
      const created = await createClass({
        database: tx as never,
        values: {
          teacherId: teacher.id,
          scheduleType: "REGULAR",
          format: "IN_PERSON",
          sharedStageId: stage.id,
          semesterId: source.id,
          startDate: classStart,
          slots: CLASSES[key],
        },
        recordedById: admin.id,
      });
      const request = await requestSessionGeneration(tx, {
        scope: { classId: created.id },
        requestedById: admin.id,
        now,
      });
      return { classId: created.id, requestId: request.id };
    });
    await processSessionGeneration({ database, payload: { requestId, classId } });
    for (const student of STUDENTS.filter((x) => x.classKey === key))
      await database.$transaction(
        (tx) =>
          createStudent(tx, {
            student,
            classId,
            stageId: stage.id,
            nextStageId: nextStage.id,
            adminId: admin.id,
            entryDate: source.startDate,
            prices,
          }),
        { timeout: 120_000 },
      );
  }

  const context = (tx: TransactionClient): OrganizationContext => ({
    database: tx,
    staffUser: admin,
    now: new Date(),
  });
  const prepared = await database.$transaction((tx) => prepareSemester(context(tx), next.id), {
    timeout: 180_000,
  });
  await database.$transaction(async (tx) => {
    await moveToSaturday(context(tx), next.id);
    await requestChange(context(tx), next.id);
  });
  console.log(JSON.stringify({ source: source.name, next: next.name, ...prepared }));
}

type Prices = { cashCents: number; version: string };

async function createStudent(
  tx: TransactionClient,
  input: {
    student: StudentSeed;
    classId: string;
    stageId: string;
    nextStageId: string;
    adminId: string;
    entryDate: Date;
    prices: Prices;
  },
): Promise<void> {
  const { student, adminId, entryDate } = input;
  const created = await tx.student.create({
    data: { fullName: student.name, birthDate: date(student.birth) },
  });
  const enrollment = await tx.enrollment.create({
    data: { studentId: created.id, classId: input.classId, entryDate },
  });
  await tx.enrollmentAction.create({
    data: {
      enrollmentId: enrollment.id,
      kind: "ENTRY",
      status: "APPLIED",
      effectiveDate: entryDate,
      recordedById: adminId,
    },
  });
  const assessment = await tx.stageAssessment.create({
    data: {
      studentId: created.id,
      stageId: input.stageId,
      startedOn: entryDate,
      createdById: adminId,
      grades: {
        create: COMPETENCES.flatMap((competence, index) =>
          (
            [
              ["BLOCK_ONE", student.grades[0], "2026-10-15"],
              ["BLOCK_TWO", student.grades[1], "2026-12-03"],
            ] as const
          ).map(([phase, base, assessedOn]) => ({
            phase,
            competence,
            score: Math.min(100, base + index * 3),
            assessedOn: date(assessedOn),
            recordedById: adminId,
          })),
        ),
      },
    },
  });
  await tx.pedagogicalProgress.create({
    data: {
      enrollmentId: enrollment.id,
      stageId: input.stageId,
      startDate: entryDate,
      assessmentId: assessment.id,
    },
  });
  await createContracts(tx, { ...input, studentId: created.id });
}

/** Past lessons (created here, since the generator starts today) are confirmed through the
 * same command as the class-record screen. Lessons that already have a record are kept. */
async function backfillAttendance(): Promise<void> {
  const teacher = await database.user.findUniqueOrThrow({
    where: { email: TEACHER.email },
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  const classes = await database.class.findMany({
    where: { teacherId: teacher.id, deletedAt: null },
    include: { semester: true },
  });
  for (const klass of classes) {
    if (iso(klass.semester.startDate) > today) continue;
    const created = await createPastSessions(database, {
      classId: klass.id,
      fromIso: iso(klass.semester.startDate),
      untilIso: today,
    });
    await recordAttendance(klass.id, teacher, STUDENTS);
    console.log(JSON.stringify({ class: klass.portalClassName, pastSessionsCreated: created }));
  }
}

async function recordAttendance(
  classId: string,
  teacher: {
    id: string;
    name: string;
    email: string;
    role: "TEACHER" | "ADMIN" | "SYSTEM_ADMIN";
    isEnabled: boolean;
  },
  students: StudentSeed[],
): Promise<void> {
  const enrollments = await database.enrollment.findMany({
    where: { classId, deletedAt: null },
    include: { student: { select: { fullName: true } } },
  });
  const sessions = (
    await database.classSession.findMany({
      where: { classId, deletedAt: null, status: "SCHEDULED" },
      include: { classRecord: { select: { id: true } } },
      orderBy: { date: "asc" },
    })
  ).filter((session) => sessionEnd(session.date, session.endTime) < now);
  for (const [index, session] of sessions.entries()) {
    if (session.classRecord) continue;
    await database.$transaction((tx) =>
      saveClassRecord(
        { database: tx, staffUser: teacher, now },
        {
          sessionId: session.id,
          version: 0,
          attendanceStamp: null,
          rows: enrollments.map((enrollment, position) => {
            const pct =
              students.find((x) => x.name === enrollment.student.fullName)?.attendancePct ?? 92;
            const absences = Math.round((sessions.length * (100 - pct)) / 100);
            // Spread each student's absences across the period, shifted per student so the
            // class never misses a lesson all at once.
            const slot = (index + position * 5) % sessions.length;
            const absent =
              Math.floor((slot * absences) / sessions.length) !==
              Math.floor(((slot + 1) * absences) / sessions.length);
            return {
              enrollmentId: enrollment.id,
              status: absent ? "ABSENT" : "PRESENT",
              content: null,
            };
          }),
          sharedContent: {
            kind: "CONTENT",
            account: "Conteúdo da lição e prática oral.",
            reference: `Lição ${index + 1}`,
            pageFrom: null,
            pageTo: null,
          },
          note: null,
        },
      ),
    );
  }
}

function paidBook(stageId: string, prices: Prices) {
  return {
    stageId,
    acquisitionSemester: null,
    acquisition: {
      stageIds: [stageId],
      category: "ADULT" as const,
      payment: "CASH" as const,
      installmentCount: 1,
      quoteVersion: prices.version,
      expectedTotalCents: prices.cashCents,
      receivedMethod: "PIX" as const,
    },
  };
}

async function createContracts(
  tx: TransactionClient,
  input: {
    student: StudentSeed;
    studentId: string;
    stageId: string;
    nextStageId: string;
    adminId: string;
    prices: Prices;
  },
): Promise<void> {
  const { student, prices } = input;
  const api = finance(tx as never, input.adminId);
  const payer = await tx.payer.create({ data: { name: student.name } });
  const base = {
    studentId: input.studentId,
    payerId: payer.id,
    durationMonths: 6,
    monthlyAmountCents: MONTHLY_CENTS,
  };
  if (student.contract === "earlyEnd") {
    const contract = await api.createMonthlyContract({
      ...base,
      commandId: randomUUID(),
      agreedOn: "2026-09-25",
      startsOn: "2026-10-01",
      firstDueDate: "2026-10-01",
      books: [paidBook(input.stageId, prices)],
    });
    await payDue(tx, api, { contractId: contract.id, payerId: payer.id });
    return;
  }
  const first = await api.createMonthlyContract({
    ...base,
    commandId: randomUUID(),
    agreedOn: "2026-07-29",
    startsOn: "2026-08-01",
    firstDueDate: "2026-08-01",
    books: [paidBook(input.stageId, prices)],
  });
  await payDue(tx, api, { contractId: first.id, payerId: payer.id });
  if (student.contract === "expiring") return;
  const prior = await tx.contract.findUniqueOrThrow({ where: { id: first.id } });
  const startsOn = plusDays(iso(prior.endsOn!), 1);
  await api.createMonthlyContract({
    ...base,
    commandId: randomUUID(),
    renewedFromId: first.id,
    agreedOn: plusDays(today, -12),
    startsOn,
    firstDueDate: startsOn,
    books: [
      student.contract === "renewedNoMaterial"
        ? { stageId: input.nextStageId, acquisitionSemester: 1, agreedPriceCents: prices.cashCents }
        : paidBook(input.nextStageId, prices),
    ],
  });
}

async function payDue(
  tx: TransactionClient,
  api: ReturnType<typeof finance>,
  input: { contractId: string; payerId: string },
): Promise<void> {
  const installments = await tx.installment.findMany({
    where: { order: { contractId: input.contractId, kind: "TUITION" } },
    orderBy: { sequenceNumber: "asc" },
  });
  for (const installment of installments) {
    if (installment.dueDate > date(today)) continue;
    const [preview] = await api.previewPayments(
      { date: iso(installment.dueDate), items: [{ installmentId: installment.id }] },
      new Date(`${today}T12:00:00.000Z`),
    );
    if (!preview?.line) throw new Error(preview?.error ?? "Parcela sem cotação.");
    const amountCents = preview.line.quote.settlementCents;
    await api.registerPayment({
      commandId: randomUUID(),
      payerId: input.payerId,
      date: installment.dueDate,
      amountCents,
      method: "PIX",
      allocations: [{ installmentId: installment.id, amountCents }],
    });
  }
}

async function placementOf(context: OrganizationContext, semesterId: string, name: string) {
  return context.database.semesterPlacement.findFirstOrThrow({
    where: { semesterId, deletedAt: null, student: { fullName: name } },
  });
}

async function moveToSaturday(context: OrganizationContext, semesterId: string): Promise<void> {
  const row = await placementOf(context, semesterId, MOVES_TO_SATURDAY);
  const saturdayStudent = await placementOf(context, semesterId, "Gustavo Ribeiro");
  if (!saturdayStudent.planId) throw new Error("A turma de sábado não foi preparada.");
  await savePlacement(context, {
    id: row.id,
    version: row.version,
    semesterId,
    studentId: row.studentId,
    planId: saturdayStudent.planId,
    stageId: row.stageId,
    sourceProgressId: row.sourceProgressId,
    mode: "ADVANCE",
    notes: "Mudou de turno no trabalho; pediu o sábado de manhã.",
  });
}

async function requestChange(context: OrganizationContext, semesterId: string): Promise<void> {
  const row = await placementOf(context, semesterId, ASKS_FOR_CHANGE);
  await saveContinuity(context, {
    semesterId,
    id: row.id,
    version: row.version,
    continuity: "CHANGE",
    reason: "Vai começar faculdade aos sábados; precisa de uma turma à noite.",
  });
}

function sessionEnd(day: Date, endTime: Date): Date {
  return new Date(`${iso(day)}T${endTime.toISOString().slice(11, 19)}-03:00`);
}
