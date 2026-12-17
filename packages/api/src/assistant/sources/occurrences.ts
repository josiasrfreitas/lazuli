import { OccurrenceCategory, OccurrenceStatus } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { occurrenceScope } from "../../occurrences/data.js";
import { occurrenceFilters } from "../../occurrences/read.js";
import { dateOnly, timeOnly } from "../../class-records/data.js";
import { classRows } from "./classes.js";
import { catalogLabels } from "./labels.js";
import { timeFields, shift } from "./attendance.js";
import {
  category,
  field,
  day,
  month,
  weekdays,
  person,
  reference,
  classReference,
  label,
  limit,
  SourceError,
  dateFields,
  type Source,
} from "./contract.js";

export const occurrences: Source = {
  key: "lista_ocorrencias",
  subject: "ocorrências",
  meaning:
    "Ocorrência por data da aula ou do fato, sem relato. Sem ambas as datas, fica fora dos filtros de mês e período. cadastro é o dia de registro em São Paulo.",
  date: { column: "data", basis: "event", meaning: "Data da aula ou do fato." },
  example: "situacao=OPEN",
  paths: ["occurrences.list", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    cadastro: field("Cadastro", day),
    mes: field("Mês", month),
    hora: field("Hora", label),
    turno: shift,
    ocorrencia: field("Ocorrência", reference),
    aluno: field("Aluno", person),
    aula: field("Aula", reference),
    turma: field("Turma", classReference),
    situacao: field(
      "Situação",
      category(Object.values(OccurrenceStatus), {
        OPEN: "Aberta",
        FOLLOWING_UP: "Em acompanhamento",
        CLOSED: "Encerrada",
      }),
    ),
    categoria: field(
      "Categoria",
      category(Object.values(OccurrenceCategory), {
        MATERIAL: "Material",
        HOMEWORK: "Tarefa",
        PARTICIPATION: "Participação",
        BEHAVIOR: "Comportamento",
        LEARNING: "Aprendizagem",
        OTHER: "Outra",
      }),
    ),
    dias_da_turma: field("Dias", weekdays),
  },
  async query(context) {
    const { tx, actor, references, from, to } = context;
    const ids = context.personIds?.get("aluno");
    const rows = await tx.pedagogicalOccurrence.findMany({
      where: {
        AND: [occurrenceScope({ staffUser: actor }), occurrenceFilters({ from, to })],
        ...(ids && { studentId: { in: [...ids] } }),
      },
      select: {
        id: true,
        studentId: true,
        status: true,
        category: true,
        occurredOn: true,
        occurredTime: true,
        createdAt: true,
        classSession: { select: { date: true, id: true, classId: true, startTime: true } },
      },
      take: limit + 1,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (rows.length > limit)
      throw new SourceError(
        "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    const classes = await classRows(context, {
      ids: [
        ...new Set(rows.flatMap((row) => (row.classSession ? [row.classSession.classId] : []))),
      ],
      labels: await catalogLabels(context),
    });
    const days = new Map(classes.map((group) => [group.turma, group.dias_da_turma]));
    return rows.map((row) => {
      const session = row.classSession;
      const date = session?.date ?? row.occurredOn;
      const time = session ? timeOnly(session.startTime) : row.occurredTime;
      const turma = session ? references.token(session.classId) : null;
      return {
        ...dateFields(date ? dateOnly(date) : null),
        cadastro: saoPauloDateOnly(row.createdAt),
        ...(time ? timeFields(time) : { hora: null, turno: null }),
        ocorrencia: references.token(row.id),
        aluno: references.token(row.studentId),
        aula: session ? references.token(session.id) : null,
        turma,
        situacao: row.status,
        categoria: row.category,
        dias_da_turma: turma ? (days.get(turma) ?? null) : null,
      };
    });
  },
};
