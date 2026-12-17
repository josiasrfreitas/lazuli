import { studentAge, ageBand } from "../../dashboard/home-audience.js";
import { StudentStatus } from "@lazuli/db/prisma";
import { catalogLabels } from "./labels.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import { contractAt } from "@lazuli/db/formation";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { buildStudentListWhere } from "../../students/list-query.js";
import { classRows } from "./classes.js";
import {
  category,
  field,
  documentReference,
  dateFields,
  dateLength,
  type ReadContext,
  day,
  month,
  label,
  limit,
  SourceError,
  stage,
  classReference,
  reference,
  teacher,
  person,
  quantity,
  weekdays,
  flag,
  type Source,
} from "./contract.js";

function ageFields(
  birthDate: Date | null,
  today: string,
): { idade: number | null; faixa_etaria: string } {
  const age = studentAge(birthDate, today);
  return { idade: age, faixa_etaria: ageBand(age).label };
}

async function firstEntries(
  { tx, now }: ReadContext,
  ids: string[],
): Promise<Map<string, string | undefined>> {
  const cutoff = new Date(saoPauloDateOnly(now));
  const earliest = await tx.enrollment.groupBy({
    by: ["studentId"],
    where: {
      deletedAt: null,
      studentId: { in: ids },
      class: { deletedAt: null },
      entryDate: { lte: cutoff },
      OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }],
    },
    _min: { entryDate: true },
  });
  return new Map(
    earliest.map((entry) => [
      entry.studentId,
      entry._min.entryDate?.toISOString().slice(0, dateLength),
    ]),
  );
}
function classFields(group: Awaited<ReturnType<typeof classRows>>[number] | undefined): {
  professor: string | null;
  estagio_turma: string | null;
  trilha: string | null;
  dias_da_turma: string | null;
} {
  return {
    professor: group?.professor ?? null,
    estagio_turma: group?.estagio ?? null,
    trilha: group?.trilha ?? null,
    dias_da_turma: group?.dias_da_turma ?? null,
  };
}
async function studentHistory(
  context: ReadContext,
  rows: { id: string }[],
): Promise<{
  first: Map<string, string | undefined>;
  expired: Set<string>;
}> {
  const ids = rows.map((row) => row.id);
  const first = await firstEntries(context, ids);
  const expired = await expiredContracts(context, ids);
  return { first, expired };
}

async function expiredContracts(context: ReadContext, ids: string[]): Promise<Set<string>> {
  if (!context.columns.has("contrato_vencido")) return new Set();
  const today = new Date(saoPauloDateOnly(context.now));
  const current = contractAt(today);
  const students = await context.tx.student.findMany({
    where: {
      id: { in: ids },
      contracts: { some: { ...current, endsOn: { lt: today } }, none: current },
    },
    select: { id: true },
  });
  return new Set(students.map(({ id }) => id));
}

export const activeStudentMeaning =
  "Aluno ativo é quem estuda hoje (matriculado_agora=true), mesmo com contrato vencido ou pagamento pendente. situacao é do cadastro. Para afirmar que está matriculado, exige-se matrícula paga, material pago e contrato assinado. O sistema não registra a assinatura. Informe o que sabe e o que falta, sem confirmar matrícula só por estar ativo ou ter lugar em turma futura.";

export const students: Source = {
  subject: "alunos",
  key: "lista_alunos",
  example: "idade=12",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data de cadastro. Idade e matrícula de hoje.",
  },
  teacherMeaning: "professor é da turma atual.",
  meaning:
    activeStudentMeaning +
    " Aluno por cadastro, idade hoje e faixa_etaria do Analytics, responsável e matrícula atual mais recente. estagio é a progressão individual ou o estágio da turma quando não há progressão. estagio_turma, trilha e dias são da turma atual.",
  paths: ["students.list", "students.byId", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    aluno: field("Aluno", person),
    cpf: field("CPF", documentReference),
    cpf_responsavel: field("CPF do responsável", documentReference),
    idade: field("Idade", quantity("years")),
    faixa_etaria: field("Faixa etária", label),
    responsavel: field("Responsável", person),
    situacao: field(
      "Situação",
      category(Object.values(StudentStatus), {
        ACTIVE: "Ativo",
        INACTIVE: "Inativo",
        DROPPED: "Desistente",
        SUSPENDED: "Suspenso",
        COMPLETED: "Concluído",
        INTAKE: "Em entrada",
      }),
    ),
    matricula: field("Matrícula", reference),
    turma: field("Turma", classReference),
    estagio: field("Estágio", stage),
    entrada_na_turma: field("Entrada na turma", day),
    primeira_entrada_na_escola: field("Primeira entrada na escola", day),
    contrato_vencido: field("Contrato vencido sem outro vigente", {
      ...flag,
      access: { read: ["contracts-receivables"], filter: [], group: [] },
    }),
    matriculado_agora: field("Matriculado agora", flag),
    matriculado: field("Matriculado", flag),
    professor: field("Professor", teacher),
    estagio_turma: field("Estágio da turma", stage),
    trilha: field("Trilha", label),
    dias_da_turma: field("Dias", weekdays),
  },
  async query(context) {
    const { tx, now, from, to, references } = context;
    const today = saoPauloDateOnly(now);
    const cutoff = new Date(today);
    const rows = await tx.student.findMany({
      take: limit + 1,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      where: buildStudentListWhere(
        { status: "all", registeredFrom: from, registeredTo: to, now },
        {},
      ),
      select: {
        id: true,
        birthDate: true,
        guardianId: true,
        createdAt: true,
        status: true,
        enrollments: {
          where: enrolledOn(cutoff),
          orderBy: { entryDate: "desc" },
          take: 1,
          select: {
            id: true,
            classId: true,
            entryDate: true,
            class: { select: { sharedStageId: true } },
            progressRecords: {
              where: {
                deletedAt: null,
                startDate: { lte: cutoff },
                OR: [{ endDate: null }, { endDate: { gte: cutoff } }],
              },
              orderBy: { startDate: "desc" },
              take: 1,
              select: { stageId: true },
            },
          },
        },
      },
    });
    if (rows.length > limit)
      throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
    const { first, expired } = await studentHistory(context, rows);
    const classIds = rows.flatMap((row) => row.enrollments.map((item) => item.classId));
    const labels = await catalogLabels(context);
    const classes = await classRows(context, { ids: [...new Set(classIds)], labels });
    const groups = new Map(classes.map((group) => [group.turma, group]));
    const stageOf = (
      current: (typeof rows)[number]["enrollments"][number] | undefined,
    ): string | null =>
      labels.stage(current?.progressRecords[0]?.stageId ?? current?.class.sharedStageId);
    return rows.map((row) => {
      const current = row.enrollments[0];
      const group = current ? groups.get(references.token(current.classId)) : undefined;
      return {
        ...dateFields(saoPauloDateOnly(row.createdAt)),
        aluno: references.token(row.id),
        cpf: references.document(row.id),
        cpf_responsavel: row.guardianId ? references.document(row.guardianId) : null,
        ...ageFields(row.birthDate, today),
        responsavel: row.guardianId ? references.token(row.guardianId) : null,
        situacao: row.status,
        matricula: current ? references.token(current.id) : null,
        turma: current ? references.token(current.classId) : null,
        estagio: stageOf(current),
        contrato_vencido: expired.has(row.id),
        matriculado_agora: !!current,
        matriculado: !!current,
        entrada_na_turma: current?.entryDate.toISOString().slice(0, dateLength) ?? null,
        primeira_entrada_na_escola: first.get(row.id) ?? null,
        ...classFields(group),
      };
    });
  },
};
