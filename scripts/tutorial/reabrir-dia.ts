/**
 * Desfaz um dia sem aula de gravação anterior e devolve as aulas da turma da história naquele dia,
 * para a coordenação criar o dia de novo diante da câmera e ver o impacto real.
 *
 *   node --import tsx scripts/tutorial/reabrir-dia.ts --data 2026-12-18
 *
 * Só mexe em interrupções de um único dia com o título "Formação de professores" e no dia fechado
 * gerado por elas; depois pede a geração de aulas da turma da história (T1-SEX do professor do
 * tutorial). Só roda no staging (ver staging-guard).
 */
import { requestSessionGeneration } from "../../packages/api/src/session-generation/requests.js";
import { processSessionGeneration } from "../../packages/worker-handlers/src/sessions/process-generation.js";
import { stagingDatabase, TUTORIAL_TEACHER } from "./staging-guard.js";

const TITLE = "Formação de professores";

function parseDate(argv: string[]): string {
  const index = argv.indexOf("--data");
  const value = argv[index + 1] ?? "";
  if (index < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use --data AAAA-MM-DD.");
  return value;
}

const iso = parseDate(process.argv);
const date = new Date(`${iso}T00:00:00Z`);
const database = stagingDatabase();
try {
  const now = new Date();
  const teacher = await database.user.findUniqueOrThrow({
    where: { email: TUTORIAL_TEACHER.email },
    select: { id: true },
  });
  const interruptions = await database.academicInterruption.updateMany({
    where: { deletedAt: null, title: TITLE, fromDate: date, throughDate: date },
    data: { deletedAt: now, sourceKey: null },
  });
  const closed = await database.schoolClosedDay.updateMany({
    where: { date, deletedAt: null, calendarManaged: true },
    data: { deletedAt: now },
  });
  const classes = await database.class.findMany({
    where: {
      teacherId: teacher.id,
      deletedAt: null,
      scheduleSlots: { some: { weekday: "FRIDAY", deletedAt: null } },
    },
    select: { id: true, portalClassName: true },
  });
  const generated: string[] = [];
  for (const row of classes) {
    const request = await requestSessionGeneration(database as never, {
      scope: { classId: row.id },
      requestedById: teacher.id,
      now,
    });
    await processSessionGeneration({
      database,
      payload: { classId: row.id, requestId: request.id },
    });
    generated.push(row.portalClassName ?? row.id);
  }
  const sessions = await database.classSession.count({
    where: {
      date,
      deletedAt: null,
      status: "SCHEDULED",
      classId: { in: classes.map((row) => row.id) },
    },
  });
  console.log(
    JSON.stringify({
      date: iso,
      interruptions: interruptions.count,
      closedDays: closed.count,
      generated,
      sessions,
    }),
  );
} finally {
  await database.$disconnect();
}
