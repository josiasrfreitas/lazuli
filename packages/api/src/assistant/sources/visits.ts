import { EntryVisitKind, EntryVisitStatus } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { activeVisit, visitMeetings } from "../../admissions/visit-read.js";
import { classRows } from "./classes.js";
import { catalogLabels } from "./labels.js";
import { candidates } from "./candidates.js";
import {
  category,
  dateFields,
  dateLength,
  day,
  field,
  flag,
  label,
  limit,
  month,
  person,
  reference,
  stage,
  teacher,
  weekdays,
  type Source,
} from "./contract.js";
import { complete, dateRange } from "./events.js";

function shift(time: string): string {
  if (time < "12:00") return "manhã";
  return time < "18:00" ? "tarde" : "noite";
}
export const visits: Source = {
  subject: "visitas e testes de nível",
  key: "lista_visitas",
  example: "tipo=PLACEMENT",
  meaning:
    "Visita, experimental ou teste de nível (PLACEMENT) por data marcada. estagio é o nível do teste; nivel_cadastro é a indicação na ficha, mesmo sem correção. Sem confirmação da família.",
  date: { column: "data", basis: "event", meaning: "Data marcada para a visita." },
  paths: ["admissions.byId", "admissions.list", "classes.list"],
  capabilities: [],
  people: candidates.people!,
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    hora: field("Hora", label),
    turno: field("Turno", label),
    fim: field("Fim", label),
    visita: field("Visita", reference),
    interessado: field("Interessado", person),
    professor: field("Professor", teacher),
    turma: field("Turma", reference),
    aula: field("Aula", reference),
    tipo: field(
      "Tipo",
      category(Object.values(EntryVisitKind), {
        INTRODUCTION: "Apresentação",
        TRIAL: "Experimental",
        PLACEMENT: "Teste de nível",
      }),
    ),
    situacao: field(
      "Situação",
      category(Object.values(EntryVisitStatus), {
        SCHEDULED: "Agendada",
        ATTENDED: "Compareceu",
        ABSENT: "Faltou",
        CANCELLED: "Cancelada",
      }),
    ),
    reagendar: field("Precisa reagendar a experimental", flag),
    correcao: field("Correção", day),
    estagio: field("Estágio do teste", stage),
    matriculado: field("Matriculado", flag),
    nivel_cadastro: field("Nível no cadastro", stage),
    situacao_cadastro: field("Situação no cadastro", candidates.columns.situacao!),
    aluno: field("Aluno", person),
    dias_da_turma: field("Dias da turma", weekdays),
  },
  async query(context) {
    const { tx, personIds, references, columns } = context;
    const ids = personIds?.get("interessado");
    const students = personIds?.get("aluno");
    const teachers = personIds?.get("professor");
    const rows = await tx.entryVisit.findMany({
      where: {
        ...activeVisit,
        date: dateRange(context),
        candidate: { deletedAt: null, ...(students && { studentId: { in: [...students] } }) },
        ...(ids && { candidateId: { in: [...ids] } }),
      },
      select: {
        id: true,
        candidateId: true,
        teacherId: true,
        scheduleSlotId: true,
        classId: true,
        classSessionId: true,
        kind: true,
        status: true,
        date: true,
        startTime: true,
        endTime: true,
        assessment: { select: { correctedAt: true, stageId: true } },
        candidate: { select: { enrollmentId: true, stageId: true, status: true, studentId: true } },
      },
      take: limit + 1,
    });
    const resolve = await visitMeetings(tx, complete(rows), context.now);
    const selected = rows
      .map((row) => ({ ...row, ...resolve(row) }))
      .filter((row) => !teachers || (row.teacherId && teachers.includes(row.teacherId)));
    const labels = await catalogLabels(context);
    const groups = await classRows(
      { ...context, columns: new Set(["dias_da_turma"]) },
      { ids: selected.flatMap((row) => (row.classId ? [row.classId] : [])), labels },
    );
    const days = new Map(groups.map((group) => [group.turma, group.dias_da_turma]));
    return selected.map((row) => {
      const time = row.startTime;
      const turma = row.classId ? references.token(row.classId) : null;
      return {
        ...dateFields(row.date.toISOString().slice(0, dateLength)),
        hora: time,
        turno: shift(time),
        fim: row.endTime,
        visita: references.token(row.id),
        interessado: references.token(row.candidateId),
        professor:
          columns.has("professor") && row.teacherId ? references.token(row.teacherId) : null,
        turma,
        aula: row.classSessionId ? references.token(row.classSessionId) : null,
        tipo: row.kind,
        situacao: row.status,
        reagendar: row.needsReschedule,
        correcao: row.assessment?.correctedAt ? saoPauloDateOnly(row.assessment.correctedAt) : null,
        estagio: labels.stage(row.assessment?.stageId),
        matriculado: !!row.candidate.enrollmentId,
        nivel_cadastro: labels.stage(row.candidate.stageId),
        situacao_cadastro: row.candidate.status,
        aluno: row.candidate.studentId ? references.token(row.candidate.studentId) : null,
        dias_da_turma: turma ? (days.get(turma) ?? null) : null,
      };
    });
  },
};
