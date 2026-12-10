/**
 * Capítulos 5, 6 e 7 (chamada, notas e consulta do professor) e base dos capítulos 2 e 3.
 *
 *   node --import tsx scripts/tutorial/seed-turmas-professor.ts
 *
 * Requer `seed-equipe.ts`. Cria três turmas do professor fictício Rafael Tavares no período
 * vigente, iniciadas há cerca de um mês, com sete alunos fictícios cada. As aulas são geradas
 * pelo mesmo gerador do worker (de hoje em diante); as anteriores, por `past-sessions.ts`. As aulas passadas recebem chamada e conteúdo pelo mesmo comando
 * da tela de registro, exceto a mais recente da turma de segunda/quarta, que fica pendente.
 * Não cria contratos. Reexecutável: reaproveita turmas, alunos e registros já criados.
 */
import type { ClassCreateInput } from "@lazuli/validators";
import { createClass } from "../../packages/api/src/classes/data.js";
import { requestSessionGeneration } from "../../packages/api/src/session-generation/requests.js";
import { saveClassRecord } from "../../packages/api/src/class-records/write.js";
import { processSessionGeneration } from "../../packages/worker-handlers/src/sessions/process-generation.js";
import { stagingDatabase, TUTORIAL_TEACHER } from "./staging-guard.js";
import { createPastSessions } from "./past-sessions.js";

type Weekday = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY";
const CLASS_START = "2026-11-09";
const CLASSES: {
  stage: string;
  slots: { weekday: Weekday; startTime: string; endTime: string }[];
  students: string[];
  leavePending?: boolean;
}[] = [
  {
    stage: "E2",
    slots: (["MONDAY", "WEDNESDAY"] as const).map((weekday) => ({
      weekday,
      startTime: "19:00",
      endTime: "20:00",
    })),
    students: [
      "Ana Clara Bittencourt",
      "Caio Henrique Sampaio",
      "Débora Lins Figueiredo",
      "Eduardo Quintela",
      "Fabiana Rocha Mattos",
      "Gabriel Antunes Brito",
      "Heloísa Paranhos",
    ],
    leavePending: true,
  },
  {
    stage: "T1",
    slots: (["TUESDAY", "THURSDAY"] as const).map((weekday) => ({
      weekday,
      startTime: "19:00",
      endTime: "20:00",
    })),
    students: [
      "Igor Valadares",
      "Júlia Castanheira",
      "Leonardo Prates",
      "Manuela Saraiva Koch",
      "Nicolas Ferraz",
      "Otávio Brandão Leal",
      "Priscila Amaral Dutra",
    ],
  },
  {
    stage: "F1",
    slots: [{ weekday: "FRIDAY", startTime: "18:00", endTime: "20:00" }],
    students: [
      "Raquel Montenegro",
      "Sérgio Tavolaro",
      "Tânia Rebouças",
      "Ulisses Carvalhal",
      "Vanessa Gouveia",
      "Wagner Pimentel Assis",
      "Yasmin Coutinho",
    ],
  },
];
const ACCOUNTS = [
  "Revisão do vocabulário da unidade e prática oral em pares.",
  "Leitura do texto da lição e exercícios de compreensão.",
  "Apresentação da estrutura gramatical nova e exercícios do livro.",
  "Listening da lição e conversação guiada.",
];

const database = stagingDatabase();
try {
  const teacher = await database.user.findUniqueOrThrow({
    where: { email: TUTORIAL_TEACHER.email },
    select: { id: true, name: true, email: true, role: true, isEnabled: true },
  });
  await seed(teacher);
} finally {
  await database.$disconnect();
}

async function seed(teacher: {
  id: string;
  name: string;
  email: string;
  role: "TEACHER" | "ADMIN" | "SYSTEM_ADMIN";
  isEnabled: boolean;
}): Promise<void> {
  const period = await database.period.findFirstOrThrow({
    where: {
      deletedAt: null,
      startDate: { lte: new Date(`${CLASS_START}T00:00:00Z`) },
      endDate: { gte: new Date() },
    },
  });
  const now = new Date();
  const summary: Record<string, number> = {};
  for (const spec of CLASSES) {
    const stage = await database.stage.findFirstOrThrow({
      where: {
        internalCode: spec.stage,
        deletedAt: null,
        track: { name: "Adultos / English Main" },
      },
    });
    const existing = await database.class.findFirst({
      where: {
        teacherId: teacher.id,
        sharedStageId: stage.id,
        semesterId: period.id,
        deletedAt: null,
      },
    });
    let classId = existing?.id;
    if (!classId) {
      const created = await database.$transaction(async (tx) => {
        const values: ClassCreateInput = {
          teacherId: teacher.id,
          scheduleType: "REGULAR",
          format: "IN_PERSON",
          sharedStageId: stage.id,
          semesterId: period.id,
          startDate: CLASS_START,
          slots: spec.slots,
        };
        const row = await createClass({ database: tx as never, values, recordedById: teacher.id });
        const request = await requestSessionGeneration(tx, {
          scope: { classId: row.id },
          requestedById: teacher.id,
          now,
        });
        return { classId: row.id, requestId: request.id };
      });
      await processSessionGeneration({ database, payload: created });
      classId = created.classId;
    }

    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
      now,
    );
    await createPastSessions(database, { classId, fromIso: CLASS_START, untilIso: todayIso });

    const entryDate = new Date(`${CLASS_START}T00:00:00Z`);
    for (const [position, fullName] of spec.students.entries()) {
      const enrolled = await database.enrollment.count({
        where: { classId, deletedAt: null, student: { fullName } },
      });
      if (enrolled) continue;
      // Enrollment and its active progress must be committed together (deferred check).
      await database.$transaction(async (tx) => {
        const orphan = await tx.student.findFirst({
          where: { fullName, deletedAt: null, enrollments: { none: {} } },
        });
        const student =
          orphan ??
          (await tx.student.create({
            data: {
              fullName,
              birthDate: new Date(Date.UTC(1988 + position * 2, position, 10 + position)),
            },
          }));
        const enrollment = await tx.enrollment.create({
          data: { studentId: student.id, classId, entryDate },
        });
        await tx.enrollmentAction.create({
          data: {
            enrollmentId: enrollment.id,
            kind: "ENTRY",
            status: "APPLIED",
            effectiveDate: entryDate,
            recordedById: teacher.id,
          },
        });
        await tx.pedagogicalProgress.create({
          data: { enrollmentId: enrollment.id, stageId: stage.id, startDate: entryDate },
        });
      });
    }

    const enrollments = await database.enrollment.findMany({
      where: { classId, deletedAt: null },
      orderBy: { student: { fullName: "asc" } },
    });
    const past = await database.classSession.findMany({
      where: { classId, deletedAt: null, status: "SCHEDULED", classRecord: { is: null } },
      orderBy: { date: "asc" },
    });
    const ended = past.filter((session) => sessionEnd(session.date, session.endTime) < now);
    const lastEnded = (
      await database.classSession.findMany({
        where: { classId, deletedAt: null, status: "SCHEDULED", date: { lte: now } },
        orderBy: { date: "desc" },
        take: 2,
      })
    ).find((session) => sessionEnd(session.date, session.endTime) < now);
    const toRecord = spec.leavePending
      ? ended.filter((session) => session.id !== lastEnded?.id)
      : ended;
    let recorded = 0;
    for (const [index, session] of toRecord.entries()) {
      await database.$transaction((tx) =>
        saveClassRecord(
          { database: tx, staffUser: teacher, now },
          {
            sessionId: session.id,
            version: 0,
            attendanceStamp: null,
            rows: enrollments.map((enrollment, row) => ({
              enrollmentId: enrollment.id,
              // About one absence per lesson, rotating through the class.
              status: (row + index) % 8 === 7 ? "ABSENT" : "PRESENT",
              content: null,
            })),
            sharedContent: {
              kind: index % 4 === 0 ? "REVIEW" : "CONTENT",
              account: ACCOUNTS[index % ACCOUNTS.length]!,
              reference: `Lição ${index + 1}`,
              pageFrom: 10 + index * 4,
              pageTo: 13 + index * 4,
            },
            note: null,
          },
        ),
      );
      recorded += 1;
    }
    summary[spec.stage] = recorded;
  }
  console.log(JSON.stringify({ period: period.name, recordedSessions: summary }));
}

function sessionEnd(date: Date, endTime: Date): Date {
  const day = date.toISOString().slice(0, 10);
  const time = endTime.toISOString().slice(11, 19);
  return new Date(`${day}T${time}-03:00`);
}
