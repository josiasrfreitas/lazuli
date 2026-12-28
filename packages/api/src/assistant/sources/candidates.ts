import type { TransactionClient } from "@lazuli/db";
import { AdmissionStatus, LeadInterest, LeadSource } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { allocationQueue } from "../../admissions/queue.js";
import { studentAge } from "../../dashboard/home-audience.js";
import { classes } from "./classes.js";
import { catalogLabels } from "./labels.js";
import {
  category,
  day,
  field,
  flag,
  limit,
  person,
  quantity,
  reference,
  stage,
  type Source,
  type SourcePerson,
} from "./contract.js";
import { calendarDate, calendarFields, complete, instantRange } from "./events.js";

async function candidatePeople(tx: TransactionClient): Promise<SourcePerson[]> {
  const rows = await tx.admissionCandidate.findMany({
    where: { deletedAt: null },
    select: { id: true, fullName: true, studentId: true, contactName: true },
  });
  return rows.flatMap((row) => [
    {
      id: row.id,
      name: row.fullName,
      kind: "INTERESSADO" as const,
      ...(row.studentId && { related: new Set([row.studentId]) }),
    },
    ...(row.contactName
      ? [
          {
            id: "contact:" + row.id,
            name: row.contactName,
            kind: "INTERESSADO" as const,
            maskOnly: true,
          },
        ]
      : []),
  ]);
}

export const candidates: Source = {
  subject: "interessados",
  key: "lista_interessados",
  example: "situacao=WAITING",
  meaning:
    "Cadastro por chegada, até hoje por padrão. Só fila atual, sem histórico de saídas, semestre de interesse ou turno desejado.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Chegada do interessado e situação de hoje.",
  },
  paths: ["admissions.list"],
  capabilities: [],
  columns: {
    ...calendarFields,
    interessado: field("Interessado", { ...person, people: candidatePeople }),
    aluno: field("Aluno", person),
    matricula: field("Matrícula", reference),
    idade: field("Idade", quantity("years")),
    situacao: field(
      "Situação",
      category(Object.values(AdmissionStatus), {
        WAITING: "Aguardando",
        ENROLLED: "Matriculado",
        ARCHIVED: "Arquivado",
      }),
    ),
    interesse: field(
      "Interesse",
      category(Object.values(LeadInterest), {
        UNKNOWN: "Não informado",
        LOW: "Baixo",
        MEDIUM: "Médio",
        HIGH: "Alto",
      }),
    ),
    origem: field(
      "Origem",
      category(Object.values(LeadSource), {
        REFERRAL: "Indicação",
        INSTAGRAM: "Instagram",
        WHATSAPP: "WhatsApp",
        WEBSITE: "Site",
        SCHOOL_VISIT: "Visita à escola",
        GOOGLE: "Google",
        OTHER: "Outra",
      }),
    ),
    tipo: classes.columns.tipo!,
    formato: classes.columns.formato!,
    estagio: field("Estágio", stage),
    fila: field(
      "Fila",
      category(["ppt", "regular", "unspecified"], {
        ppt: "Personalizada",
        regular: "Regular",
        unspecified: "Não definida",
      }),
    ),
    na_fila: field("Na fila", flag),
    fila_desde: field("Na fila desde", day),
    com_matricula: field("Com matrícula", flag),
    matriculado: field("Matriculado", flag),
  },
  async query(context) {
    const { tx, references, now, personIds } = context;
    const today = saoPauloDateOnly(now);
    const ids = personIds?.get("interessado");
    const students = personIds?.get("aluno");
    const rows = await tx.admissionCandidate.findMany({
      where: {
        deletedAt: null,
        createdAt: instantRange({ ...context, to: context.to ?? today }),
        ...(ids && { id: { in: [...ids] } }),
        ...(students && { studentId: { in: [...students] } }),
      },
      select: {
        id: true,
        studentId: true,
        enrollmentId: true,
        birthDate: true,
        createdAt: true,
        status: true,
        interest: true,
        source: true,
        scheduleType: true,
        format: true,
        stageId: true,
        allocationPendingAt: true,
      },
      take: limit + 1,
    });
    const queue = await tx.$queryRaw<{ id: string; queue: string }[]>(allocationQueue);
    const queues = new Map(queue.map((row) => [row.id, row.queue]));
    const labels = await catalogLabels(context);
    return complete(rows).map((row) => ({
      ...calendarDate(saoPauloDateOnly(row.createdAt)),
      interessado: references.token(row.id),
      aluno: row.studentId ? references.token(row.studentId) : null,
      matricula: row.enrollmentId ? references.token(row.enrollmentId) : null,
      idade: studentAge(row.birthDate, today),
      situacao: row.status,
      interesse: row.interest,
      origem: row.source,
      tipo: row.scheduleType,
      formato: row.format,
      estagio: labels.stage(row.stageId),
      fila: queues.get(row.id) ?? null,
      na_fila: queues.has(row.id),
      fila_desde:
        queues.has(row.id) && row.allocationPendingAt
          ? saoPauloDateOnly(row.allocationPendingAt)
          : null,
      com_matricula: !!row.enrollmentId,
      matriculado: !!row.enrollmentId,
    }));
  },
};
