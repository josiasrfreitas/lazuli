/**
 * Turma da história do vídeo (caps. 2 a 9): Transitions 1 do professor fictício Rafael Tavares,
 * às sextas, no período 2026.2, iniciada em agosto, com sete colegas fictícios.
 *
 *   node --import tsx scripts/tutorial/seed-turma-historia.ts --hora 14:00
 *
 * `--hora` é o início da aula de sexta (a aula dura 1h30). `--aula-hoje HH:MM-HH:MM` (opcional) põe a
 * aula de hoje num horário em que a tela já a libera, para gravar fora do horário real: cancela a
 * aula de hoje presa ao horário semanal (sem apagá-la) e cria uma aula avulsa de hoje nesse horário;
 * cancela também as outras aulas de hoje do professor, para a da história ser a primeira do Início.
 * Pode ser rodado de novo só para mover o horário. Rodar na manhã da gravação, antes da
 * aula: as aulas de hoje em diante vêm do mesmo gerador do worker; as anteriores, de
 * `past-sessions.ts`. Todas as aulas passadas recebem chamada e conteúdo pelo mesmo comando da tela
 * de registro, exceto a última antes de hoje, que fica sem baixa (cena 4.8). Não cria notas (o
 * professor lança na cena 5.2) nem contratos. Requer `seed-equipe.ts`. Reexecutável: reaproveita a
 * turma, os alunos e os registros já criados.
 */
import type { ClassCreateInput } from "@lazuli/validators";
import { createClass } from "../../packages/api/src/classes/data.js";
import { requestSessionGeneration } from "../../packages/api/src/session-generation/requests.js";
import { saveClassRecord } from "../../packages/api/src/class-records/write.js";
import { processSessionGeneration } from "../../packages/worker-handlers/src/sessions/process-generation.js";
import { stagingDatabase, TUTORIAL_TEACHER } from "./staging-guard.js";
import { createPastSessions } from "./past-sessions.js";

const CLASS_START = "2026-08-07";
const STAGE = "T1";
const LESSON_MINUTES = 90;
const STUDENTS = [
  "Alice Vasconcelos",
  "Bruno Teixeira Lago",
  "Camila Arantes",
  "Diego Moura Salles",
  "Elisa Fontoura",
  "Felipe Quaresma",
  "Giovana Rezende",
];
const ACCOUNTS = [
  "Revisão do vocabulário da unidade e prática oral em pares.",
  "Leitura do texto da lição e exercícios de compreensão.",
  "Apresentação da estrutura gramatical nova e exercícios do livro.",
  "Listening da lição e conversação guiada.",
];

const { startTime, endTime } = parseHour(process.argv);
const todayLesson = parseToday(process.argv);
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

function parseHour(argv: string[]): { startTime: string; endTime: string } {
  const index = argv.indexOf("--hora");
  const value = index >= 0 ? argv[index + 1] : undefined;
  const match = value && /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new Error("Informe a hora da aula de sexta: --hora HH:MM (ex.: --hora 14:00).");
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = start + LESSON_MINUTES;
  if (start < 7 * 60 || end > 22 * 60) throw new Error("A aula precisa caber entre 07:00 e 22:00.");
  const hhmm = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return { startTime: hhmm(start), endTime: hhmm(end) };
}

function parseToday(argv: string[]): { start: string; end: string } | null {
  const index = argv.indexOf("--aula-hoje");
  if (index < 0) return null;
  const match = /^([0-2]\d:[0-5]\d)-([0-2]\d:[0-5]\d)$/.exec(argv[index + 1] ?? "");
  if (!match || match[1]! >= match[2]!)
    throw new Error("Use --aula-hoje HH:MM-HH:MM, com início antes do fim.");
  return { start: match[1]!, end: match[2]! };
}

function clock(hhmm: string): Date {
  return new Date(`1970-01-01T${hhmm}:00.000Z`);
}

async function moveTodayLesson(
  classId: string,
  teacherId: string,
  todayIso: string,
  lesson: { start: string; end: string },
): Promise<string> {
  const today = new Date(`${todayIso}T00:00:00Z`);
  // Other lessons of the teacher today would take the top of his Início.
  await database.classSession.updateMany({
    where: {
      // Generated lessons may leave usualTeacherId empty; the class teacher still owns them.
      OR: [{ usualTeacherId: teacherId }, { usualTeacherId: null, class: { teacherId } }],
      date: today,
      deletedAt: null,
      status: "SCHEDULED",
      classRecord: { is: null },
      NOT: { classId, scheduleSlotId: null },
    },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelReason: "Gravação do vídeo tutorial",
    },
  });
  const loose = await database.classSession.findFirst({
    where: { classId, date: today, scheduleSlotId: null, deletedAt: null },
  });
  if (loose) {
    await database.classSession.update({
      where: { id: loose.id },
      data: { startTime: clock(lesson.start), endTime: clock(lesson.end), status: "SCHEDULED" },
    });
    return loose.id;
  }
  const created = await database.classSession.create({
    data: {
      classId,
      usualTeacherId: teacherId,
      date: today,
      startTime: clock(lesson.start),
      endTime: clock(lesson.end),
    },
  });
  return created.id;
}

async function seed(teacher: {
  id: string;
  name: string;
  email: string;
  role: "TEACHER" | "ADMIN" | "SYSTEM_ADMIN";
  isEnabled: boolean;
}): Promise<void> {
  const now = new Date();
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  const period = await database.period.findFirstOrThrow({
    where: {
      deletedAt: null,
      startDate: { lte: new Date(`${CLASS_START}T00:00:00Z`) },
      endDate: { gte: now },
    },
  });
  const stage = await database.stage.findFirstOrThrow({
    where: { internalCode: STAGE, deletedAt: null, track: { name: "Adultos / English Main" } },
  });

  const candidates = await database.class.findMany({
    where: {
      teacherId: teacher.id,
      sharedStageId: stage.id,
      semesterId: period.id,
      deletedAt: null,
      scheduleSlots: { some: { weekday: "FRIDAY", deletedAt: null } },
    },
    include: { scheduleSlots: { where: { deletedAt: null } } },
  });
  const existing = candidates.find((row) =>
    row.scheduleSlots.some((slot) => slot.startTime.toISOString().slice(11, 16) === startTime),
  );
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
        slots: [{ weekday: "FRIDAY", startTime, endTime }],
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

  const pastCreated = await createPastSessions(database, {
    classId,
    fromIso: CLASS_START,
    untilIso: todayIso,
  });

  const entryDate = new Date(`${CLASS_START}T00:00:00Z`);
  for (const [position, fullName] of STUDENTS.entries()) {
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
            birthDate: new Date(Date.UTC(1990 + position * 2, position, 8 + position)),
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
    where: { classId, deletedAt: null, student: { fullName: { in: STUDENTS } } },
    orderBy: { student: { fullName: "asc" } },
  });
  // Only lessons before today: today's lesson is the one recorded on camera.
  const beforeToday = await database.classSession.findMany({
    where: {
      classId,
      deletedAt: null,
      status: "SCHEDULED",
      date: { lt: new Date(`${todayIso}T00:00:00Z`) },
    },
    orderBy: { date: "asc" },
    include: { classRecord: { select: { id: true } } },
  });
  const leftPending = beforeToday.at(-1);
  const toRecord = beforeToday.filter(
    (session) => !session.classRecord && session.id !== leftPending?.id,
  );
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
  }

  const lessonToday = todayLesson
    ? await moveTodayLesson(classId, teacher.id, todayIso, todayLesson)
    : null;

  const klass = await database.class.findUniqueOrThrow({
    where: { id: classId },
    select: { portalClassName: true },
  });
  const today = await database.classSession.count({
    where: { classId, deletedAt: null, date: new Date(`${todayIso}T00:00:00Z`) },
  });
  console.log(
    JSON.stringify({
      period: period.name,
      class: klass.portalClassName,
      classId,
      slot: `FRIDAY ${startTime}-${endTime}`,
      pastSessionsCreated: pastCreated,
      recordedNow: toRecord.length,
      leftPending: leftPending?.date.toISOString().slice(0, 10) ?? null,
      lessonToday: today > 0,
      looseLessonToday: lessonToday ? { id: lessonToday, ...todayLesson } : null,
    }),
  );
}
