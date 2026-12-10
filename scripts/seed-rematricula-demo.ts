/**
 * Cenário de demonstração da revisão de vínculos (rematrícula) para o próximo período.
 *
 * Roda sobre o mundo de fixtures sem o próximo período, num banco local:
 *
 *   pnpm seed --sem-proximo-semestre
 *   pnpm exec dotenv -e .env -- node --import tsx scripts/seed-rematricula-demo.ts
 *
 * Cria o período seguinte, quatro turmas de origem com 16 alunos fictícios e prepara as turmas
 * (o mesmo comando do botão "Preparar turmas"). Três turmas não têm nenhum registro acadêmico,
 * como a escola opera hoje; a turma de E2 tem notas e chamadas, como seria o estado ideal.
 * Os alunos cobrem: pré-confirmados, contrato a renovar, contrato que termina na primeira metade
 * do período, material sem compra, avanço para outra turma, repetência no último estágio (VIP),
 * pedido de troca de turma, nota abaixo de 60 e frequência abaixo de 75%.
 */
import { randomUUID } from "node:crypto";
import { createDbClient, type TransactionClient } from "../packages/db/src/client.js";
import { getDatabaseUrl } from "../packages/db/src/config.js";
import { DEV_ADMIN } from "../packages/db/src/seed-dev-data.js";
import {
  addDays,
  isoOf,
  saoPauloTodayIso,
  timeOfDay,
} from "../packages/db/src/seed-dev-support.js";
import { resolvePortalClassName } from "../packages/api/src/classes/portal-name.js";
import { finance } from "../packages/api/src/finance/index.js";
import { readMaterialPrice } from "../packages/api/src/finance/internal/settings.js";
import { prepareSemester } from "../packages/api/src/semester-organization/prepare.js";
import { savePlacement } from "../packages/api/src/semester-organization/write.js";
import { saveContinuity } from "../packages/api/src/semester-organization/lifecycle.js";
import type { OrganizationContext } from "../packages/api/src/semester-organization/data.js";
import { organizationSemester } from "./seed/semester-organization-calendar.js";

const url = new URL(getDatabaseUrl());
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/lazuli_"))
  throw new Error("Este cenário só pode ser criado num banco PostgreSQL local do Lazuli.");

type Weekday = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY";
type ClassKey = "noite" | "sabado" | "vip" | "ideal";
type Contract = "renewed" | "renewedNoMaterial" | "expiring" | "earlyEnd";
type StudentSeed = {
  name: string;
  birth: string;
  classKey: ClassKey;
  contract: Contract;
  attendancePct?: number;
  grades?: [number, number];
};

const CLASSES: Record<
  ClassKey,
  {
    stage: string;
    teacher: string;
    scheduleType: "REGULAR" | "VIP";
    capacity: number;
    slots: { weekday: Weekday; startTime: string; endTime: string }[];
  }
> = {
  noite: {
    stage: "T1",
    teacher: "iago@fisklagarto.com.br",
    scheduleType: "REGULAR",
    capacity: 12,
    slots: (["TUESDAY", "THURSDAY"] as const).map((weekday) => ({
      weekday,
      startTime: "18:00",
      endTime: "19:30",
    })),
  },
  sabado: {
    stage: "T1",
    teacher: "damares@fisklagarto.com.br",
    scheduleType: "REGULAR",
    capacity: 12,
    slots: [{ weekday: "SATURDAY", startTime: "09:00", endTime: "11:30" }],
  },
  vip: {
    stage: "FIF",
    teacher: "bruno@fisklagarto.com.br",
    scheduleType: "VIP",
    capacity: 1,
    slots: [{ weekday: "WEDNESDAY", startTime: "20:00", endTime: "21:00" }],
  },
  ideal: {
    stage: "E2",
    teacher: "najara@fisklagarto.com.br",
    scheduleType: "REGULAR",
    capacity: 12,
    slots: (["MONDAY", "WEDNESDAY"] as const).map((weekday) => ({
      weekday,
      startTime: "18:00",
      endTime: "19:30",
    })),
  },
};

const STUDENTS: StudentSeed[] = [
  { name: "Mariana Albuquerque", birth: "1994-03-11", classKey: "noite", contract: "renewed" },
  { name: "Thiago Nascimento", birth: "1999-07-02", classKey: "noite", contract: "renewed" },
  { name: "Beatriz Carvalho", birth: "2001-10-23", classKey: "noite", contract: "renewed" },
  { name: "Rodrigo Pacheco", birth: "1990-01-30", classKey: "noite", contract: "expiring" },
  { name: "Juliana Moreira", birth: "1997-05-17", classKey: "noite", contract: "earlyEnd" },
  { name: "Felipe Andrade", birth: "1993-12-04", classKey: "noite", contract: "renewedNoMaterial" },
  { name: "Larissa Teixeira", birth: "2000-08-09", classKey: "noite", contract: "renewed" },
  { name: "Gustavo Ribeiro", birth: "1988-04-21", classKey: "sabado", contract: "renewed" },
  { name: "Camila Duarte", birth: "1996-09-14", classKey: "sabado", contract: "expiring" },
  { name: "Pedro Henrique Lima", birth: "2002-02-27", classKey: "sabado", contract: "renewed" },
  { name: "Rafael Moura", birth: "1995-11-08", classKey: "sabado", contract: "renewed" },
  { name: "Helena Vasconcelos", birth: "1985-06-19", classKey: "vip", contract: "renewed" },
  {
    name: "Ana Luísa Fonseca",
    birth: "1998-01-15",
    classKey: "ideal",
    contract: "renewed",
    attendancePct: 92,
    grades: [82, 88],
  },
  {
    name: "Bruno Cavalcanti",
    birth: "1992-03-03",
    classKey: "ideal",
    contract: "renewed",
    attendancePct: 88,
    grades: [50, 54],
  },
  {
    name: "Letícia Ramos",
    birth: "2003-07-29",
    classKey: "ideal",
    contract: "renewed",
    attendancePct: 62,
    grades: [74, 79],
  },
  {
    name: "Vinícius Prado",
    birth: "1991-10-10",
    classKey: "ideal",
    contract: "renewed",
    attendancePct: 96,
    grades: [90, 86],
  },
];
const MOVES_TO_SATURDAY = "Larissa Teixeira";
const ASKS_FOR_CHANGE = "Rafael Moura";
const COMPETENCES = ["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const;
const WEEKDAY_INDEX: Record<Weekday, number> = {
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};
const MONTHLY_CENTS = 42_000;
const ATTENDANCE_SESSIONS = 24;
const SOURCE_CONTRACT_START = "2026-08-01";

const database = createDbClient();
const today = saoPauloTodayIso();
const date = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const plusDays = (iso: string, days: number): string => isoOf(addDays(date(iso), days));

try {
  const [existing, admin] = await Promise.all([
    database.student.count({ where: { fullName: { in: STUDENTS.map((s) => s.name) } } }),
    database.user.findUniqueOrThrow({
      where: { email: DEV_ADMIN.email },
      select: { id: true, name: true, email: true, role: true, isEnabled: true },
    }),
  ]);
  if (existing)
    throw new Error("O cenário de rematrícula já existe; nenhum registro foi alterado.");
  const source = await database.period.findFirstOrThrow({
    where: { deletedAt: null, startDate: { lte: date(today) }, endDate: { gte: date(today) } },
  });
  if (await database.period.count({ where: { startDate: { gt: source.endDate } } }))
    throw new Error("O próximo período já existe. Rode antes: pnpm seed --sem-proximo-semestre");
  const staffUser = { ...admin, role: "ADMIN" as const };

  const next = await database.$transaction(
    async (tx) => {
      const nextPeriod = await organizationSemester(tx, {
        authoredAt: new Date(),
        adminId: admin.id,
      });
      const prices = await readMaterialPrice(tx);
      if (!prices) throw new Error("Configurações financeiras ausentes.");
      const classes = new Map<ClassKey, { id: string; stageId: string; nextStageId: string }>();
      for (const key of Object.keys(CLASSES) as ClassKey[])
        classes.set(key, await createClass(tx, { key, sourceId: source.id, adminId: admin.id }));
      const sessions = await createSessions(
        tx,
        classes.get("ideal")!.id,
        admin.id,
        source.startDate,
      );
      for (const student of STUDENTS)
        await createStudent(tx, {
          student,
          classroom: classes.get(student.classKey)!,
          adminId: admin.id,
          sourceStart: source.startDate,
          sessions,
          prices: prices.adult,
        });
      return nextPeriod;
    },
    { timeout: 180_000 },
  );

  const context = (tx: TransactionClient): OrganizationContext => ({
    database: tx,
    staffUser,
    now: new Date(),
  });
  const prepared = await database.$transaction((tx) => prepareSemester(context(tx), next.id), {
    timeout: 180_000,
  });
  await database.$transaction(async (tx) => {
    await moveToSaturday(context(tx), next.id);
    await requestChange(context(tx), next.id);
  });
  process.stdout.write(
    `${JSON.stringify({ database: url.pathname, today, period: next.name, ...prepared }, null, 2)}\n`,
  );
} finally {
  await database.$disconnect();
}

async function createClass(
  tx: TransactionClient,
  input: { key: ClassKey; sourceId: string; adminId: string },
): Promise<{ id: string; stageId: string; nextStageId: string }> {
  const spec = CLASSES[input.key];
  const stage = await tx.stage.findFirstOrThrow({
    where: { internalCode: spec.stage, deletedAt: null, track: { name: "Adultos / English Main" } },
  });
  const following = await tx.stage.findFirst({
    where: { trackId: stage.trackId, sequence: { gt: stage.sequence }, deletedAt: null },
    orderBy: { sequence: "asc" },
  });
  const teacher = await tx.user.findUniqueOrThrow({ where: { email: spec.teacher } });
  const semester = await tx.period.findUniqueOrThrow({ where: { id: input.sourceId } });
  const fields = {
    teacherId: teacher.id,
    scheduleType: spec.scheduleType,
    sharedStageId: stage.id,
  };
  const portalClassName = await resolvePortalClassName(tx, {
    ...fields,
    slots: spec.slots,
    format: "IN_PERSON",
  });
  const created = await tx.class.create({
    data: {
      ...fields,
      format: "IN_PERSON",
      year: semester.startDate.getUTCFullYear(),
      capacity: spec.capacity,
      status: "ACTIVE",
      internalCode: `${semester.name}-DEMO-${input.key.toUpperCase()}`,
      portalClassName,
      originalPortalClassName: portalClassName,
      semesterId: semester.id,
      scheduleSlots: {
        create: spec.slots.map((slot) => ({
          weekday: slot.weekday,
          startTime: timeOfDay(slot.startTime),
          endTime: timeOfDay(slot.endTime),
        })),
      },
    },
  });
  await tx.classTeacherAssignment.create({
    data: {
      classId: created.id,
      teacherId: teacher.id,
      effectiveDate: semester.startDate,
      recordedById: input.adminId,
    },
  });
  return { id: created.id, stageId: stage.id, nextStageId: following?.id ?? stage.id };
}

/** Only the ideal-state class has attendance: confirmed past lessons on its two weekdays. */
async function createSessions(
  tx: TransactionClient,
  classId: string,
  adminId: string,
  sourceStart: Date,
): Promise<string[]> {
  const slots = await tx.classScheduleSlot.findMany({ where: { classId } });
  const ids: string[] = [];
  let day = plusDays(isoOf(sourceStart), 7);
  while (ids.length < ATTENDANCE_SESSIONS && day < today) {
    const weekday = date(day).getUTCDay();
    const slot = slots.find((item) => WEEKDAY_INDEX[item.weekday as Weekday] === weekday);
    if (slot) {
      const session = await tx.classSession.create({
        data: {
          classId,
          scheduleSlotId: slot.id,
          usualTeacherId: (await tx.class.findUniqueOrThrow({ where: { id: classId } })).teacherId,
          date: date(day),
          startTime: slot.startTime,
          endTime: slot.endTime,
          attendanceConfirmedAt: new Date(`${day}T22:00:00.000Z`),
          attendanceConfirmedById: adminId,
        },
      });
      ids.push(session.id);
    }
    day = plusDays(day, 1);
  }
  return ids;
}

type Prices = NonNullable<Awaited<ReturnType<typeof readMaterialPrice>>>["adult"];

async function createStudent(
  tx: TransactionClient,
  input: {
    student: StudentSeed;
    classroom: { id: string; stageId: string; nextStageId: string };
    adminId: string;
    sourceStart: Date;
    sessions: string[];
    prices: Prices;
  },
): Promise<void> {
  const { student, classroom, adminId } = input;
  const created = await tx.student.create({
    data: { fullName: student.name, birthDate: date(student.birth) },
  });
  const entryDate = input.sourceStart;
  const enrollment = await tx.enrollment.create({
    data: { studentId: created.id, classId: classroom.id, entryDate },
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
  const grades = student.grades;
  const assessment = grades
    ? await tx.stageAssessment.create({
        data: {
          studentId: created.id,
          stageId: classroom.stageId,
          startedOn: entryDate,
          createdById: adminId,
          grades: {
            create: COMPETENCES.flatMap((competence, index) =>
              (
                [
                  ["BLOCK_ONE", grades[0]],
                  ["BLOCK_TWO", grades[1]],
                ] as const
              ).map(([phase, base], block) => ({
                phase,
                competence,
                // Small spread per competence; the first one is always the weakest.
                score: Math.min(100, base + index * 3),
                assessedOn: date(block === 0 ? "2026-10-14" : "2026-12-02"),
                recordedById: adminId,
              })),
            ),
          },
        },
      })
    : null;
  await tx.pedagogicalProgress.create({
    data: {
      enrollmentId: enrollment.id,
      stageId: classroom.stageId,
      startDate: entryDate,
      assessmentId: assessment?.id ?? null,
    },
  });
  if (student.attendancePct !== undefined) {
    const absent = Math.round((input.sessions.length * (100 - student.attendancePct)) / 100);
    await tx.attendance.createMany({
      data: input.sessions.map((classSessionId, index) => ({
        enrollmentId: enrollment.id,
        classSessionId,
        // Spread the absences across the semester instead of clustering them.
        status:
          Math.floor((index * absent) / input.sessions.length) !==
          Math.floor(((index + 1) * absent) / input.sessions.length)
            ? ("ABSENT" as const)
            : ("PRESENT" as const),
        recordedById: adminId,
      })),
    });
  }
  await createContracts(tx, {
    student,
    studentId: created.id,
    classroom,
    adminId,
    prices: input.prices,
  });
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
    classroom: { stageId: string; nextStageId: string };
    adminId: string;
    prices: Prices;
  },
): Promise<void> {
  const { student, classroom, prices } = input;
  const api = finance(tx, input.adminId);
  const payer = await tx.payer.create({ data: { name: student.name } });
  const base = {
    studentId: input.studentId,
    payerId: payer.id,
    durationMonths: 6,
    monthlyAmountCents: MONTHLY_CENTS,
  };
  if (student.contract === "earlyEnd") {
    // Joined the plan late: coverage ends before the midpoint of the next period.
    const contract = await api.createMonthlyContract({
      ...base,
      commandId: randomUUID(),
      agreedOn: "2026-09-25",
      startsOn: "2026-10-01",
      firstDueDate: "2026-10-01",
      books: [paidBook(classroom.nextStageId, prices)],
    });
    await payDue(tx, api, { contractId: contract.id, payerId: payer.id });
    return;
  }
  const first = await api.createMonthlyContract({
    ...base,
    commandId: randomUUID(),
    agreedOn: "2026-07-29",
    startsOn: SOURCE_CONTRACT_START,
    firstDueDate: SOURCE_CONTRACT_START,
    books: [paidBook(classroom.stageId, prices)],
  });
  await payDue(tx, api, { contractId: first.id, payerId: payer.id });
  if (student.contract === "expiring") return;
  const prior = await tx.contract.findUniqueOrThrow({ where: { id: first.id } });
  const startsOn = plusDays(isoOf(prior.endsOn!), 1);
  const repeats = classroom.nextStageId === classroom.stageId;
  await api.createMonthlyContract({
    ...base,
    commandId: randomUUID(),
    renewedFromId: first.id,
    agreedOn: plusDays(today, -12),
    startsOn,
    firstDueDate: startsOn,
    books: [
      student.contract === "renewedNoMaterial" || repeats
        ? {
            stageId: repeats ? null : classroom.nextStageId,
            acquisitionSemester: repeats ? null : 1,
            agreedPriceCents: prices.cashCents,
          }
        : paidBook(classroom.nextStageId, prices),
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
      { date: isoOf(installment.dueDate), items: [{ installmentId: installment.id }] },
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

/** A schedule change into the Saturday class: an advance into another class, without grades. */
async function moveToSaturday(context: OrganizationContext, semesterId: string): Promise<void> {
  const row = await placementOf(context, semesterId, MOVES_TO_SATURDAY);
  const saturday = await context.database.semesterClassPlan.findFirstOrThrow({
    where: {
      semesterId,
      deletedAt: null,
      sourceClass: { internalCode: { endsWith: "DEMO-SABADO" } },
    },
  });
  await savePlacement(context, {
    id: row.id,
    version: row.version,
    semesterId,
    studentId: row.studentId,
    planId: saturday.id,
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
