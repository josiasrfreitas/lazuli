import { saoPauloDateOnly } from "@lazuli/domain";
import { currentEnrollmentWhere } from "../../classes/read.js";
import { buildStudentListWhere } from "../../students/list-query.js";
import { classRows } from "./classes.js";
import {
  dateFields,
  dateLength,
  type ReadContext,
  day,
  month,
  label,
  limit,
  SourceError,
  stage,
  reference,
  teacher,
  person,
  quantity,
  weekdays,
  flag,
  normalize,
  type Source,
} from "./contract.js";

const yearLength = 4;
const monthOffset = 5;
function age(birth: Date | null, today: string): number | null {
  if (!birth) return null;
  const date = birth.toISOString().slice(0, dateLength);
  return (
    Number(today.slice(0, yearLength)) -
    Number(date.slice(0, yearLength)) -
    Number(today.slice(monthOffset) < date.slice(monthOffset))
  );
}
function stageCodes(
  stages: ReadonlyMap<string, string>,
): (name: string | undefined) => string | null {
  const codes = new Map<string, string | null>();
  for (const [code, name] of stages) {
    const key = normalize(name);
    codes.set(key, codes.has(key) ? null : code);
  }
  return (name: string | undefined) =>
    name && !stages.has(name) ? (codes.get(normalize(name)) ?? name) : (name ?? null);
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
export const students: Source = {
  key: "lista_alunos",
  example: "idade=12",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data de cadastro. Idade e matrícula de hoje.",
  },
  meaning:
    "Aluno por cadastro, idade hoje, responsável e matrícula atual mais recente. estagio é a progressão individual ou o estágio da turma quando não há progressão. estagio_turma, professor, trilha e dias são da turma atual.",
  paths: ["students.list", "students.byId", "classes.list"],
  capabilities: [],
  columns: {
    data: day,
    mes: month,
    aluno: person,
    idade: quantity("years"),
    responsavel: person,
    situacao: label,
    matricula: reference,
    turma: reference,
    estagio: stage,
    entrada_na_turma: day,
    primeira_entrada_na_escola: day,
    matriculado_agora: flag,
    matriculado: flag,
    professor: teacher,
    estagio_turma: stage,
    trilha: label,
    dias_da_turma: weekdays,
  },
  async query(context) {
    const { tx, now, from, to, references } = context;
    const today = saoPauloDateOnly(now);
    const cutoff = new Date(today);
    const rows = await tx.student.findMany({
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
          where: currentEnrollmentWhere(cutoff),
          orderBy: { entryDate: "desc" },
          take: 1,
          select: {
            id: true,
            classId: true,
            entryDate: true,
            class: { select: { sharedStage: { select: { name: true } } } },
            progressRecords: {
              where: {
                deletedAt: null,
                startDate: { lte: cutoff },
                OR: [{ endDate: null }, { endDate: { gte: cutoff } }],
              },
              orderBy: { startDate: "desc" },
              take: 1,
              select: { stage: { select: { name: true } } },
            },
          },
        },
      },
    });
    if (rows.length > limit)
      throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
    const first = await firstEntries(
      context,
      rows.map((row) => row.id),
    );
    const classes = await classRows(context);
    const groups = new Map(classes.map((group) => [group.turma, group]));
    const code = stageCodes(references.stages);
    const stageOf = (
      current: (typeof rows)[number]["enrollments"][number] | undefined,
    ): string | null =>
      code(current?.progressRecords[0]?.stage.name ?? current?.class.sharedStage?.name);
    return rows.map((row) => {
      const current = row.enrollments[0];
      const group = current ? groups.get(references.token(current.classId)) : undefined;
      return {
        ...dateFields(saoPauloDateOnly(row.createdAt)),
        aluno: references.token(row.id),
        idade: age(row.birthDate, today),
        responsavel: row.guardianId ? references.token(row.guardianId) : null,
        situacao: row.status,
        matricula: current ? references.token(current.id) : null,
        turma: current ? references.token(current.classId) : null,
        estagio: stageOf(current),
        matriculado_agora: !!current,
        matriculado: !!current,
        entrada_na_turma: current?.entryDate.toISOString().slice(0, dateLength) ?? null,
        primeira_entrada_na_escola: first.get(row.id) ?? null,
        ...classFields(group),
      };
    });
  },
};
