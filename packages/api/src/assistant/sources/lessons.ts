import { pendingClassRecordCutoff } from "../../class-records/pending-policy.js";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { sessionSubstitute } from "@lazuli/db/appointment-evidence";
import { weekdayOf, teachingMinutes } from "@lazuli/domain";
import {
  recordSessionInclude,
  responsibleTeacher,
  dateOnly,
  timeOnly,
} from "../../class-records/data.js";
import { isUnfinishedLesson } from "../../teachers/lesson-time.js";
import { usualTeacherOn } from "../../teachers/responsibility.js";
import { shift, timeFields } from "./attendance.js";
import { catalogLabels, semesterLabel } from "./labels.js";
import {
  field,
  category,
  day,
  month,
  weekdays,
  weekdayNames,
  dateFields,
  flag,
  stage,
  label,
  teacher,
  reference,
  classReference,
  quantity,
  limit,
  SourceError,
  type Source,
  type ReadContext,
} from "./contract.js";

const minutesPerHour = 60;
function rollCall(
  row: {
    date: Date;
    endTime: Date;
    attendanceConfirmedAt: Date | null;
    classRecord: { deletedAt: Date | null } | null;
  },
  { now, recorded }: { now: Date; recorded: boolean },
): Record<string, boolean | string> {
  const confirmed = Boolean(row.attendanceConfirmedAt);
  const pending =
    !confirmed &&
    row.classRecord === null &&
    !isUnfinishedLesson(row, pendingClassRecordCutoff(now));
  const ended = !isUnfinishedLesson(row, now);
  const unconfirmed = ended ? "faltando" : "futura";
  return {
    encerrado: ended,
    chamada_confirmada: confirmed,
    chamada_pendente: pending,
    registro_com_chamada: recorded && confirmed,
    cancelada: false,
    situacao_chamada: confirmed ? "confirmada" : unconfirmed,
  };
}

function changed(
  substituted: boolean,
  { scheduled, start }: { scheduled: string | null; start: string },
): boolean {
  return substituted || (scheduled !== null && scheduled !== start);
}

export const lessons: Source = {
  key: "lista_aulas",
  subject: "aulas",
  example: "chamada_pendente=true",
  meaning:
    "Aula não cancelada por data. encerrado=true se o horário já terminou, false se em andamento ou futura. professor é quem deu a aula segundo o registro ou, sem registro, o responsável previsto. titular é o habitual. A próxima aula do painel inclui a em andamento até o fim. A próxima a começar exige início futuro. Agendamento não comprova experiência, use registro_com_chamada=true. Para pendências do painel use chamada_pendente=true (sem registro e sem chamada três dias após o fim). situacao_chamada=faltando inclui aulas encerradas ainda na carência. futura inclui as em andamento sem chamada.",
  date: { column: "data", basis: "event", meaning: "Data da aula." },
  paths: ["classes.sessions", "classRecords.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    hora: field("Início", label),
    turno: shift,
    hora_grade: field("Hora da grade", label),
    alterada: field("Alterada", flag),
    fim: field("Fim", label),
    encerrado: field("Intervalo encerrado", flag),
    horas: field("Horas", quantity("hours")),
    aula: field("Aula", reference),
    turma: field("Turma", classReference),
    semestre: field("Semestre", label),
    estagio: field("Estágio", stage),
    trilha: field("Trilha", label),
    professor: field("Professor registrado ou previsto", teacher),
    titular: field("Professor habitual", teacher),
    substituto: field("Substituto", teacher),
    registro_com_chamada: field("Registro com chamada", flag),
    chamada_confirmada: field("Chamada confirmada", flag),
    chamada_pendente: field("Chamada pendente", flag),
    situacao_chamada: field(
      "Situação da chamada",
      category(["confirmada", "faltando", "futura"], {
        confirmada: "Confirmada",
        faltando: "Faltando",
        futura: "Futura",
      }),
    ),
    cancelada: field("Cancelada", flag),
  },
  async query(context) {
    const { tx, now, references, columns } = context;
    const rows = await loadLessons(context);
    const substitutions = await selectedSubstitutions(tx, rows);
    const labels = await catalogLabels(context);
    const token = (key: string, id?: string | null): string | null =>
      id && columns.has(key) ? references.token(id) : null;
    return rows.map((session) => {
      const row = {
        ...session,
        class: { ...session.class, substitutions: substitutions.get(session.classId) ?? [] },
      };
      const date = dateOnly(row.date);
      const startTime = timeOnly(row.startTime);
      const endTime = timeOnly(row.endTime);
      const scheduled = row.scheduleSlot ? timeOnly(row.scheduleSlot.startTime) : null;
      const substitute = sessionSubstitute(row);
      const usual = row.responsibilityFrozenAt
        ? row.usualTeacherId
        : usualTeacherOn(row.class, row.date)?.id;
      const classRecord = row.classRecord?.deletedAt ? null : row.classRecord;
      return {
        ...dateFields(date),
        dia_semana: weekdayNames[weekdayOf(date)],
        ...timeFields(startTime),
        hora_grade: scheduled,
        alterada: changed(Boolean(substitute), { scheduled, start: startTime }),
        fim: endTime,
        horas: teachingMinutes({ startTime, endTime }) / minutesPerHour,
        aula: references.token(row.id),
        turma: references.token(row.classId),
        semestre: semesterLabel(row.class.semester),
        estagio: labels.stage(row.class.sharedStageId),
        trilha: labels.track(row.class.sharedStageId),
        professor: token("professor", responsibleTeacher({ ...row, classRecord })?.id),
        titular: token("titular", usual),
        substituto: token("substituto", substitute?.teacherId),
        ...rollCall(row, { now, recorded: Boolean(classRecord) }),
      };
    });
  },
};

const lessonSelect = {
  id: true,
  classId: true,
  date: true,
  startTime: true,
  endTime: true,
  scheduleSlotId: true,
  responsibilityFrozenAt: true,
  usualTeacherId: true,
  attendanceConfirmedAt: true,
  scheduleSlot: { select: { startTime: true } },
  class: {
    select: {
      ...recordSessionInclude.class.select,
      substitutions: false,
      sharedStageId: true,
      semester: { select: { name: true, startDate: true, endDate: true } },
    },
  },
  classRecord: {
    select: {
      deletedAt: true,
      teachingTeacher: recordSessionInclude.classRecord.include.teachingTeacher,
    },
  },
} as const satisfies Prisma.ClassSessionSelect;
type Lesson = Prisma.ClassSessionGetPayload<{ select: typeof lessonSelect }>;
const loadLessons = async ({ tx, from, to }: ReadContext): Promise<Lesson[]> => {
  const rows = await tx.classSession.findMany({
    where: {
      deletedAt: null,
      status: "SCHEDULED",
      class: { deletedAt: null },
      date: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
    },
    select: lessonSelect,
    orderBy: [{ date: "asc" }, { startTime: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  if (rows.length > limit)
    throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
  return rows;
};

type Substitution = Parameters<typeof sessionSubstitute>[0]["class"]["substitutions"][number];
async function selectedSubstitutions(
  tx: TransactionClient,
  rows: { id: string; date: Date; scheduleSlotId: string | null }[],
): Promise<Map<string, Substitution[]>> {
  const byClass = new Map<string, Substitution[]>();
  if (rows.length === 0) return byClass;
  const dates = new Map<string, Date[]>();
  for (const row of rows) {
    if (!row.scheduleSlotId) continue;
    const days = dates.get(row.scheduleSlotId) ?? [];
    days.push(row.date);
    dates.set(row.scheduleSlotId, days);
  }
  const projection = recordSessionInclude.class.select.substitutions;
  const matches = await tx.classSubstitution.findMany({
    ...projection,
    where: {
      ...projection.where,
      date: { in: rows.map((row) => row.date) },
      OR: [
        { classSessionId: { in: rows.filter((row) => !row.scheduleSlotId).map((row) => row.id) } },
        ...[...dates].map(([scheduleSlotId, days]) => ({ scheduleSlotId, date: { in: days } })),
      ],
    },
    select: { ...projection.select, classId: true },
  });
  for (const match of matches) {
    const group = byClass.get(match.classId) ?? [];
    group.push(match);
    byClass.set(match.classId, group);
  }
  return byClass;
}
