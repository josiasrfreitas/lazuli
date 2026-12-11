/**
 * Libera o nome da protagonista do vídeo: a "Sofia Mendes Arruda" criada na primeira gravação
 * (lead, aluna da T1-TER/QUI-19:00 e registros do log de atividades) passa a se chamar
 * "Marina Lopes Duarte".
 *
 *   node --import tsx scripts/tutorial/rename-sofia-antiga.ts
 *
 * Só toca registros criados antes de sexta, 11/12/2026 (horário de São Paulo), para nunca
 * renomear a nova Sofia, criada pela tela no dia da gravação. Reexecutável: sem registros
 * antigos com o nome, não faz nada.
 */
import { stagingDatabase } from "./staging-guard.js";

const OLD_NAME = "Sofia Mendes Arruda";
const NEW_NAME = "Marina Lopes Duarte";
const CREATED_BEFORE = new Date("2026-12-11T00:00:00-03:00");

const database = stagingDatabase();
try {
  const old = { fullName: OLD_NAME, createdAt: { lt: CREATED_BEFORE } };
  const students = await database.student.updateMany({
    where: old,
    data: { fullName: NEW_NAME },
  });
  const candidates = await database.admissionCandidate.updateMany({
    where: old,
    data: { fullName: NEW_NAME },
  });
  const contacts = await database.admissionCandidate.updateMany({
    where: { contactName: OLD_NAME, createdAt: { lt: CREATED_BEFORE } },
    data: { contactName: NEW_NAME },
  });
  const events = await database.activityEvent.findMany({
    where: {
      occurredAt: { lt: CREATED_BEFORE },
      OR: [
        { subjectName: { contains: OLD_NAME } },
        { title: { contains: OLD_NAME } },
        { description: { contains: OLD_NAME } },
      ],
    },
    select: { id: true, subjectName: true, title: true, description: true },
  });
  for (const event of events)
    await database.activityEvent.update({
      where: { id: event.id },
      data: {
        subjectName: event.subjectName.replaceAll(OLD_NAME, NEW_NAME),
        title: event.title.replaceAll(OLD_NAME, NEW_NAME),
        description: event.description?.replaceAll(OLD_NAME, NEW_NAME) ?? null,
      },
    });
  console.log(
    JSON.stringify({
      students: students.count,
      candidates: candidates.count,
      contacts: contacts.count,
      activityEvents: events.length,
    }),
  );
} finally {
  await database.$disconnect();
}
