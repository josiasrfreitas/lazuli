import { enrolledOn } from "@lazuli/db/enrollment-on";
import { EnrollmentExitReason } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { classRows } from "./classes.js";
import { catalogLabels } from "./labels.js";
import {
  category,
  dateFields,
  dateLength,
  day,
  flag,
  field,
  label,
  limit,
  month,
  person,
  reference,
  classReference,
  SourceError,
  weekdays,
  type Source,
} from "./contract.js";

export const enrollments: Source = {
  subject: "matrículas",
  key: "lista_matriculas",
  meaning:
    "Uma linha por entrada, inclusive futuras e encerradas. Conte alunos distintos. ocupa_vaga vale só hoje. Saída vazia não prova que a pessoa segue no semestre seguinte: para uma data ou meta de outro semestre, conte só as linhas com aquele semestre.",
  example: "ocupa_vaga=true",
  date: { column: "data", basis: "event", meaning: "Entrada na turma. Ocupação de hoje." },
  paths: ["classes.roster", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    entrada: field("Entrada", day),
    saida: field("Saída", day),
    motivo: field(
      "Motivo",
      category(Object.values(EnrollmentExitReason), {
        COMPLETED: "Conclusão",
        TRANSFERRED: "Transferência",
        DROPPED: "Desistência",
        SUSPENDED: "Pausa",
        CORRECTION: "Correção",
      }),
    ),
    transferencia: field("Transferência", flag),
    matricula: field("Matrícula", reference),
    aluno: field("Aluno", person),
    turma: field("Turma", classReference),
    semestre: field("Semestre", label),
    ocupa_vaga: field("Ocupa vaga", flag),
    dias_da_turma: field("Dias", weekdays),
  },
  async query(context) {
    const { tx, now, references, from, to } = context;
    const ids = context.personIds?.get("aluno");
    const rows = await tx.enrollment.findMany({
      where: {
        deletedAt: null,
        class: { deletedAt: null },
        ...(ids && { studentId: { in: [...ids] } }),
        entryDate: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
      },
      select: {
        id: true,
        studentId: true,
        classId: true,
        entryDate: true,
        exitDate: true,
        exitReason: true,
      },
      orderBy: [{ entryDate: "asc" }, { id: "asc" }],
      take: limit + 1,
    });
    if (rows.length > limit)
      throw new SourceError(
        "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    if (rows.length === 0) return [];
    const current = await tx.enrollment.findMany({
      where: {
        ...enrolledOn(new Date(saoPauloDateOnly(now))),
        id: { in: rows.map((row) => row.id) },
      },
      select: { id: true },
    });
    const occupied = new Set(current.map((row) => row.id));
    const groups = await classRows(context, {
      ids: [...new Set(rows.map((row) => row.classId))],
      labels: await catalogLabels(context),
    });
    const byClass = new Map(groups.map((group) => [group.turma, group]));
    return rows.map((row) => {
      const entry = row.entryDate.toISOString().slice(0, dateLength);
      const group = byClass.get(references.token(row.classId));
      if (!group) throw new Error("Missing enrollment class");
      return {
        ...dateFields(entry),
        entrada: entry,
        saida: row.exitDate?.toISOString().slice(0, dateLength) ?? null,
        motivo: row.exitReason,
        transferencia: row.exitReason === "TRANSFERRED",
        matricula: references.token(row.id),
        aluno: references.token(row.studentId),
        turma: group.turma,
        semestre: group.semestre,
        ocupa_vaga: occupied.has(row.id),
        dias_da_turma: group.dias_da_turma,
      };
    });
  },
};
