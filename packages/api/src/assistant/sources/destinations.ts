import { ClassFormat } from "@lazuli/db/prisma";
import { intervalsOverlap, saoPauloDateOnly, weekdayOf } from "@lazuli/domain";
import { appointmentDestinations } from "../../appointments/read.js";
import { enrolledAtMeeting } from "../../appointments/availability.js";
import { dateOnly, timeOnly } from "../../class-records/data.js";
import { classRows } from "./classes.js";
import { catalogLabels } from "./labels.js";
import { shift, timeFields } from "./attendance.js";
import {
  field,
  category,
  day,
  month,
  weekdays,
  weekdayNames,
  dateFields,
  teacher,
  person,
  reference,
  label,
  stage,
  quantity,
  limit,
  SourceError,
  type ReadContext,
  type Source,
} from "./contract.js";

type Period = { gte: Date; lte: Date };
type Lesson = { classId: string; date: string; startTime: string; endTime: string };
type Destination = Awaited<ReturnType<typeof appointmentDestinations>>[number];
type Busy = (row: Destination, classes: Set<string>) => boolean;
const tooMany = "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).";

async function meetings({ tx }: ReadContext, date: Period): Promise<Lesson[]> {
  const sessions = await tx.classSession.findMany({
    where: { deletedAt: null, status: "SCHEDULED", class: { deletedAt: null }, date },
    select: { classId: true, date: true, startTime: true, endTime: true },
    orderBy: [{ date: "asc" }, { startTime: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  if (sessions.length > limit) throw new SourceError(tooMany);
  return sessions.map((row) => ({
    classId: row.classId,
    date: dateOnly(row.date),
    startTime: timeOnly(row.startTime),
    endTime: timeOnly(row.endTime),
  }));
}

async function busyStudent(
  { tx }: ReadContext,
  { studentId, date }: { studentId: string; date: Period },
): Promise<Busy> {
  const enrollments = await tx.enrollment.findMany({
    where: {
      studentId,
      deletedAt: null,
      entryDate: { lte: date.lte },
      OR: [{ exitDate: null }, { exitDate: { gt: date.gte } }],
    },
    select: { classId: true, entryDate: true, exitDate: true },
    take: limit + 1,
  });
  if (enrollments.length > limit) throw new SourceError(tooMany);
  const visits = await tx.pedagogicalAppointment.findMany({
    where: { deletedAt: null, studentId, date, status: { not: "CANCELLED" } },
    select: { date: true, startTime: true, endTime: true },
    take: limit + 1,
  });
  if (visits.length > limit) throw new SourceError(tooMany);
  const booked = visits.map((row) => ({
    date: dateOnly(row.date),
    startTime: timeOnly(row.startTime),
    endTime: timeOnly(row.endTime),
  }));
  return (row, classes) =>
    booked.some((item) => item.date === row.date && intervalsOverlap(item, row)) ||
    [...classes].some((classId) => enrolledAtMeeting(enrollments, { classId, date: row.date }));
}

const weekOffset = 6;
async function eligible(
  { tx, actor, now }: ReadContext,
  { sessions, to }: { sessions: Lesson[]; to: string },
): Promise<Destination[]> {
  const result: Destination[] = [];
  let through = "";
  for (const { date } of sessions) {
    if (date <= through) continue;
    const end = new Date(date);
    end.setUTCDate(end.getUTCDate() + weekOffset);
    through = dateOnly(end) < to ? dateOnly(end) : to;
    const page = await appointmentDestinations(
      { database: tx, staffUser: actor, now },
      { date, through },
    );
    result.push(...page);
  }
  return result;
}
function selectedStudent({ personIds, references }: ReadContext): string | undefined {
  const ids = personIds?.get("aluno");
  const studentId = ids?.[0];
  if (ids && (!studentId || ids.length !== 1 || !references.token(studentId).startsWith("ALUNO_")))
    throw new SourceError("Informe uma referência de aluno válida.");
  return studentId;
}
function groupByDate(sessions: Lesson[]): Map<string, Lesson[]> {
  const days = new Map<string, Lesson[]>();
  for (const session of sessions) {
    const group = days.get(session.date) ?? [];
    group.push(session);
    days.set(session.date, group);
  }
  return days;
}
export const destinations: Source = {
  key: "lista_destinos",
  subject: "destinos de reposição",
  meaning:
    "Reposição em turma por data futura, de e ate obrigatórios. Use o apelido de aluno para excluir conflitos da grade e atendimentos dele. Para excluir a origem e turmas simultâneas, use calcular SQL com instr(',' || turmas_em_conflito || ',', ',TURMA_001,') = 0, trocando o apelido. Vagas atuais, sem garantia de encaixe.",
  date: { column: "data", basis: "event", meaning: "Data da aula futura." },
  example: "de=2026-12-18, ate=2026-12-24",
  paths: [
    "appointments.destinations",
    "classes.list",
    "classes.sessions",
    "classes.roster",
    "appointments.list",
  ],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    hora: field("Início", label),
    turno: shift,
    fim: field("Fim", label),
    professor: field("Professor", teacher),
    aula: field("Aula", reference),
    turma: field("Turma", reference),
    estagio: field("Estágio", stage),
    trilha: field("Trilha", label),
    vagas: field("Vagas", quantity("seats")),
    formato: field(
      "Formato",
      category(Object.values(ClassFormat), { IN_PERSON: "Presencial", ONLINE: "On-line" }),
    ),
    aluno: field("Aluno", person),
    turmas_em_conflito: field("Turmas em conflito", label),
  },
  async query(context) {
    const { from, to, references, now } = context;
    if (!from || !to) throw new SourceError("Informe de e ate para os destinos.");
    const today = saoPauloDateOnly(now);
    if (to < today) return [];
    const date = { gte: new Date(from < today ? today : from), lte: new Date(to) };
    const studentId = selectedStudent(context);
    const sessions = await meetings(context, date);
    const days = groupByDate(sessions);
    const options = await eligible(context, { sessions, to });
    const busy = studentId ? await busyStudent(context, { studentId, date }) : null;
    const groups = await classRows(context, {
      ids: [...new Set(options.map((row) => row.classId))],
      labels: await catalogLabels(context),
    });
    const index = new Map(groups.map((group) => [group.turma, group]));
    return options.flatMap((row) => {
      const classes = new Set(
        (days.get(row.date) ?? [])
          .filter((item) => intervalsOverlap(item, row))
          .map((item) => item.classId),
      );
      if (busy?.(row, classes)) return [];
      const turma = references.token(row.classId);
      const group = index.get(turma);
      if (!group) throw new SourceError("Ocupação indisponível para uma das turmas.");
      return [
        {
          ...dateFields(row.date),
          dia_semana: weekdayNames[weekdayOf(row.date)],
          ...timeFields(row.startTime),
          fim: row.endTime,
          professor:
            row.teacher && context.columns.has("professor")
              ? references.token(row.teacher.id)
              : null,
          aula: references.token(row.id),
          turma,
          estagio: group.estagio,
          trilha: group.trilha,
          vagas: group.vagas,
          formato: row.format,
          aluno: studentId ? references.token(studentId) : null,
          turmas_em_conflito: [...classes].map((id) => references.token(id)).join(","),
        },
      ];
    });
  },
};
