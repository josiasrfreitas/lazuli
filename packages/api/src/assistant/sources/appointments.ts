import { isUnfinishedLesson } from "../../teachers/lesson-time.js";
import { AppointmentPurpose, AppointmentStatus, ClassFormat } from "@lazuli/db/prisma";
import { teachingMinutes } from "@lazuli/domain";
import { listAppointments } from "../../appointments/read.js";
import {
  category,
  field,
  flag,
  label,
  limit,
  person,
  quantity,
  reference,
  teacher,
  type Source,
} from "./contract.js";
import { checkSize, clock, eventColumns, eventDate, timeColumns } from "./makeups.js";

export const appointments: Source = {
  key: "lista_agendamentos",
  subject: "atendimentos agendados",
  example: "tipo=MAKEUP",
  date: { column: "data", basis: "event", meaning: "Data agendada do atendimento." },
  meaning:
    "aula é o destino, não a falta de origem (lista_reposicoes). encerrado=true se o horário já terminou, mesmo sem atendimento. Para realização use atendido=true e realizados_min. Atendimento vinculado não acrescenta horas à turma. destino_cancelado indica que a aula de destino foi cancelada.",
  paths: ["appointments.list"],
  capabilities: [],
  columns: {
    ...eventColumns,
    ...timeColumns,
    fim: field("Fim", label),
    encerrado: field("Intervalo encerrado", flag),
    agendamento: field("Agendamento", reference),
    aluno: field("Aluno", person),
    professor: field("Professor", teacher),
    matricula: field("Matrícula", reference),
    aula: field("Aula", reference),
    tipo: field(
      "Tipo",
      category(Object.values(AppointmentPurpose), {
        MAKEUP: "Reposição",
        PPT_COMPLEMENT: "Complemento de PPT",
        REINFORCEMENT: "Reforço",
        ASSESSMENT: "Avaliação",
      }),
    ),
    situacao: field(
      "Situação",
      category(Object.values(AppointmentStatus), {
        SCHEDULED: "Agendado",
        ATTENDED: "Realizado",
        NO_SHOW: "Não compareceu",
        CANCELLED: "Cancelado",
      }),
    ),
    formato: field(
      "Formato",
      category(Object.values(ClassFormat), { IN_PERSON: "Presencial", ONLINE: "On-line" }),
    ),
    previstos_min: field("Minutos previstos", quantity("minutes")),
    realizados_min: field("Minutos realizados", quantity("minutes")),
    atrasado: field("Atrasado", flag),
    atendido: field("Atendido", flag),
    cancelado: field("Cancelado", flag),
    destino_cancelado: field("Aula de destino cancelada", flag),
  },
  async query({ tx, actor, now, personIds, columns, from, to, references }) {
    const teachers = personIds?.get("professor");
    const rows = await listAppointments(
      { database: tx, staffUser: actor, now },
      {
        from: from ?? "0001-01-01",
        through: to ?? "9999-12-31",
        studentIds: personIds?.get("aluno"),
        teacherIds: teachers,
        take: limit + 1,
      },
    );
    checkSize(rows.length);
    const token = (id: string | null | undefined): string | null =>
      id ? references.token(id) : null;
    return rows.map((row) => ({
      ...eventDate(row.date),
      ...clock(row.startTime),
      fim: row.endTime,
      encerrado: !isUnfinishedLesson(row, now),
      agendamento: token(row.id),
      aluno: token(row.student.id),
      professor: columns.has("professor") ? token(row.teacher?.id) : null,
      matricula: token(row.enrollmentId),
      aula: token(row.targetClassSessionId),
      tipo: row.purpose,
      situacao: row.status,
      formato: row.format,
      previstos_min: teachingMinutes(row),
      realizados_min: row.performedMinutes,
      atrasado: row.overdue,
      atendido: row.status === "ATTENDED",
      cancelado: row.status === "CANCELLED",
      destino_cancelado: row.destinationCancelled,
    }));
  },
};
