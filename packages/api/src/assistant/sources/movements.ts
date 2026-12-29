import { actionHistory } from "../../classes/read.js";
import { appliedClosureReason } from "../../enrollment/close.js";
import {
  EnrollmentActionKind,
  EnrollmentActionStatus,
  EnrollmentExitReason,
} from "@lazuli/db/prisma";
import { dateOnly } from "../../class-records/data.js";
import {
  category,
  dateFields,
  day,
  field,
  limit,
  month,
  person,
  reference,
  classReference,
  weekdays,
  type Source,
} from "./contract.js";
import { checkSize } from "./makeups.js";
import { classDays, dateRange } from "./grades.js";

export const movements: Source = {
  key: "lista_movimentos",
  subject: "movimentações de matrícula",
  example: "situacao=APPLIED",
  meaning:
    "Histórico de matrícula por data efetiva, incluindo saídas, pausas e retornos. APPLIED é efetivado. Motivo apenas de fechamento efetivado, sem relato livre. Quem voltou tem RETURN ou nova ENTRY depois da saída, também antes do primeiro dia de aula. Confira lista_matriculas para saídas sem evento.",
  date: {
    column: "data",
    basis: "event",
    meaning: "Data efetiva do movimento, que pode ser futura.",
  },
  paths: ["classes.actions", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    movimento: field("Movimento", reference),
    aluno: field("Aluno", person),
    matricula: field("Matrícula", reference),
    turma: field("Turma", classReference),
    turma_anterior: field("Turma anterior", classReference),
    tipo: field(
      "Tipo",
      category(Object.values(EnrollmentActionKind), {
        ENTRY: "Entrada",
        RETURN: "Retorno",
        PAUSE: "Pausa",
        EXIT: "Saída",
        CORRECTION: "Correção",
      }),
    ),
    situacao: field(
      "Situação",
      category(Object.values(EnrollmentActionStatus), {
        SCHEDULED: "Agendado",
        APPLIED: "Efetivado",
        CANCELLED: "Cancelado",
      }),
    ),
    motivo: field(
      "Motivo",
      category(Object.values(EnrollmentExitReason), {
        COMPLETED: "Conclusão",
        TRANSFERRED: "Transferência",
        DROPPED: "Desistência",
        SUSPENDED: "Suspensão",
        CORRECTION: "Correção",
      }),
    ),
    data_anterior: field("Data anterior", day),
    dias_da_turma: field("Dias da turma", weekdays),
  },
  async query(context) {
    const { tx, references, personIds } = context;
    const ids = personIds?.get("aluno");
    const rows = await tx.enrollmentAction.findMany({
      where: {
        effectiveDate: dateRange(context),
        ...actionHistory({
          class: { deletedAt: null },
          student: { deletedAt: null },
          ...(ids ? { studentId: { in: [...ids] } } : {}),
        }),
      },
      take: limit + 1,
      orderBy: { effectiveDate: "asc" },
      select: {
        id: true,
        kind: true,
        status: true,
        effectiveDate: true,
        previousDate: true,
        exitReason: true,
        enrollmentId: true,
        enrollment: {
          select: { classId: true, studentId: true, exitReason: true, exitDate: true },
        },
        sourceEnrollment: { select: { classId: true } },
      },
    });
    checkSize(rows.length);
    const days = await classDays(context, { ids: rows.map((row) => row.enrollment.classId) });
    return rows.map((row) => {
      const turma = references.token(row.enrollment.classId);
      return {
        ...dateFields(dateOnly(row.effectiveDate)),
        movimento: references.token(row.id),
        aluno: references.token(row.enrollment.studentId),
        matricula: references.token(row.enrollmentId),
        turma,
        turma_anterior: row.sourceEnrollment
          ? references.token(row.sourceEnrollment.classId)
          : null,
        tipo: row.kind,
        situacao: row.status,
        motivo: appliedClosureReason(row),
        data_anterior: row.previousDate ? dateOnly(row.previousDate) : null,
        dias_da_turma: days.get(turma) ?? null,
      };
    });
  },
};
