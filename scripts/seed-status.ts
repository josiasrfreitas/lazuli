import { z } from "../packages/validators/src/index.js";
import { readHomePending } from "../packages/api/src/dashboard/home-pending.js";
import { readPendingLessonSummaries } from "../packages/api/src/dashboard/home-lessons.js";
import { readFile } from "node:fs/promises";
import { createDbClient } from "../packages/db/src/client.js";
import { DEV_ADMIN } from "../packages/db/src/seed-dev-data.js";
import { saoPauloTodayIso, utcDate } from "../packages/db/src/seed-dev-support.js";
import { finance } from "../packages/api/src/finance/index.js";
import { getStorage } from "../packages/storage/src/index.js";

const workspaceSchema = z.object({ urls: z.object({ web: z.string() }) });
const PHOTO_PREVIEW_COUNT = 3;

function writeStatus(message: string): void {
  process.stdout.write(`${message}\n`);
}

const database = createDbClient();
try {
  const today = saoPauloTodayIso();
  const date = utcDate(today);
  const now = new Date();
  const workspace = workspaceSchema.parse(
    JSON.parse(await readFile(new URL("../.lazuli/workspace.json", import.meta.url), "utf8")),
  );
  const current = await database.period.findFirstOrThrow({
    where: { deletedAt: null, startDate: { lte: date }, endDate: { gte: date } },
  });
  // The same administrator who signs the contracts of the seed.
  const admin = await database.user.findUniqueOrThrow({ where: { email: DEV_ADMIN.email } });
  const groups = { semesterId: current.id, deletedAt: null };
  const [
    students,
    teachers,
    classes,
    future,
    entries,
    records,
    attendance,
    grades,
    overdue,
    contracts,
    photos,
    assessmentFiles,
    documents,
  ] = await Promise.all([
    database.student.count({ where: { deletedAt: null } }),
    database.user.count({
      where: { teacherProfile: { is: { deletedAt: null } }, deletedAt: null },
    }),
    database.class.count({ where: groups }),
    database.classSession.count({
      where: { class: groups, date: { gt: date }, status: "SCHEDULED", deletedAt: null },
    }),
    database.enrollment.count({ where: { class: groups, deletedAt: null } }),
    database.classSessionRecord.count({
      where: { classSession: { class: groups, date: { lt: date } }, deletedAt: null },
    }),
    database.attendance.groupBy({
      by: ["status"],
      where: { deletedAt: null, classSession: { class: groups } },
      _count: true,
    }),
    database.assessmentGrade.aggregate({
      where: { deletedAt: null },
      _count: true,
      _avg: { score: true },
      _min: { score: true },
      _max: { score: true },
    }),
    finance(database, admin.id).listContracts({ page: 1, status: "INADIMPLENTE", now }),
    database.contract.count({ where: { deletedAt: null } }),
    database.studentDocumentFile.findMany({
      where: { kind: "photo", status: "READY", deletedAt: null },
      include: { session: { include: { student: true } } },
    }),
    database.assessmentFile.findMany({ where: { status: "READY", deletedAt: null } }),
    database.studentDocumentFile.findMany({
      where: { kind: { not: "photo" }, status: "READY", deletedAt: null },
    }),
  ]);
  writeStatus(`Escola em ${today} · ${current.name} · ${workspace.urls.web}`);
  writeStatus(
    `${students} alunos · ${teachers} professores · ${classes} turmas · ${entries} matrículas · ${records} registros de aula · ${future} aulas futuras`,
  );
  writeStatus(
    `Contratos inadimplentes: ${overdue.total}/${contracts}. Notas: ${grades._count}, média ${grades._avg.score?.toFixed(1)}, de ${grades._min.score?.toString() ?? "—"} a ${grades._max.score?.toString() ?? "—"}.`,
  );
  writeStatus(`Frequência: ${attendance.map((row) => `${row.status}: ${row._count}`).join(" · ")}`);
  const [registration, materials, lessons] = await Promise.all([
    readHomePending(database, { kind: "documents", staffUserId: admin.id, page: 1, now }),
    readHomePending(database, { kind: "materials", staffUserId: admin.id, page: 1, now }),
    readPendingLessonSummaries(database, now),
  ]);
  writeStatus(
    `Pendências da Home: ${registration.total} cadastros com anexos faltantes, ${materials.total} alunos a adquirir o próximo livro, ${lessons.reduce((sum, teacher) => sum + teacher.total, 0)} aulas sem registro.`,
  );
  const [books] = await database.$queryRaw<{ contracts: number }[]>`
    SELECT count(*)::int AS contracts FROM (
      SELECT c.id FROM "Contract" c
      JOIN "Order" o ON o.contract_id = c.id AND o.kind = 'MATERIAL'
      JOIN "Installment" i ON i.order_id = o.id
      JOIN "PaymentAllocation" a ON a.installment_id = i.id
      JOIN "PaymentEntry" p ON p.id = a.payment_entry_id AND p.date = c.agreed_on
      WHERE c.deleted_at IS NULL AND o.deleted_at IS NULL AND o.cancelled_at IS NULL
        AND a.deleted_at IS NULL AND p.deleted_at IS NULL
      GROUP BY c.id HAVING count(DISTINCT o.id) = 2
    ) paid_at_signing`;
  writeStatus(`Contratos com dois livros pagos no ato: ${books?.contracts ?? 0}.`);
  for (const file of [...photos, ...documents, ...assessmentFiles]) {
    if (!file.bucket || !file.key) throw new Error(`Arquivo sem referência: ${file.id}`);
    const result = await getStorage().read({ bucket: file.bucket, key: file.key });
    if (result.bytes.length === 0 || result.bytes.length !== file.byteLength)
      throw new Error(`Arquivo incompleto: ${file.id}`);
  }
  writeStatus(
    `Arquivos conferidos: ${photos.length} fotos, ${documents.length} documentos e ${assessmentFiles.length} anexos de avaliações.`,
  );
  for (const item of photos.slice(0, PHOTO_PREVIEW_COUNT))
    writeStatus(
      `${item.session.student?.fullName}: ${workspace.urls.web}/alunos/${item.session.studentId}`,
    );
} finally {
  await database.$disconnect();
}
