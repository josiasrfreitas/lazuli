import { ClassFormat, ClassScheduleType, ClassStatus } from "@lazuli/db/prisma";
import { catalogLabels, type CatalogLabels, semesterLabel } from "./labels.js";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { saoPauloDateOnly } from "@lazuli/domain";
import { responsibilitySelect, usualTeacherOn } from "../../teachers/responsibility.js";
import {
  dateFields,
  dateLength,
  day,
  month,
  label,
  stage,
  classReference,
  teacher,
  quantity,
  weekdays,
  flag,
  SourceError,
  limit,
  weekdayNames,
  category,
  field,
  type ReadContext,
  type Source,
} from "./contract.js";

type ClassRow = {
  data: string | null;
  mes: string | null;
  turma: string;
  semestre: string;
  professor: string | null;
  estagio: string | null;
  trilha: string | null;
  situacao: string;
  capacidade: number;
  alunos: number;
  vagas: number;
  tipo: string;
  formato: string;
  com_vaga: boolean;
  dias_da_turma: string | null;
};
async function teacherReferences(
  context: ReadContext,
  ids: string[],
): Promise<Map<string, string | null>> {
  const { columns, tx, now, references } = context;
  if (!columns.has("professor") || ids.length === 0) return new Map();
  const assignments = await tx.class.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, ...responsibilitySelect },
  });
  const today = new Date(saoPauloDateOnly(now));
  return new Map(
    assignments.map((row) => {
      const current = usualTeacherOn(row, today);
      return [row.id, current ? references.token(current.id) : null];
    }),
  );
}

// Use one bounded aggregate across all start dates, with the same pause and exit
// rules as today's roster. A class without a future start keeps today's count.
async function futureOccupancy(
  { tx, now, columns }: ReadContext,
  rows: { id: string; start: string | null }[],
): Promise<Map<string, number>> {
  const today = saoPauloDateOnly(now);
  const dates = new Map<string, string[]>();
  if (columns.has("vagas") || columns.has("alunos")) {
    for (const { id, start } of rows) {
      if (!start || start <= today) continue;
      const ids = dates.get(start) ?? [];
      ids.push(id);
      dates.set(start, ids);
    }
  }
  if (dates.size === 0) return new Map();
  const counts = await tx.enrollment.groupBy({
    by: ["classId"],
    where: {
      OR: [...dates].map(([date, ids]) => ({
        classId: { in: ids },
        ...enrolledOn(new Date(date)),
      })),
    },
    _count: { _all: true },
  });
  const occupied = new Map([...dates.values()].flat().map((id) => [id, 0]));
  for (const row of counts) occupied.set(row.classId, row._count._all);
  return occupied;
}

/** Student reads use just the classes behind the selected enrollments. */
export async function classRows(
  context: ReadContext,
  subset?: { ids: string[]; labels: CatalogLabels },
): Promise<ClassRow[]> {
  const ids = subset?.ids;
  const { tx, now, references } = context;
  if (ids?.length === 0) return [];
  const rows = await tx.class.findMany({
    where: { deletedAt: null, ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true,
      startDate: true,
      status: true,
      capacity: true,
      scheduleType: true,
      format: true,
      semester: { select: { name: true, startDate: true, endDate: true, deletedAt: true } },
      sharedStageId: true,
      scheduleSlots: {
        where: { deletedAt: null },
        ...(context.columns.has("dias_da_turma") ? {} : { take: 0 }),
        select: { weekday: true },
        orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
      },
      _count: { select: { enrollments: { where: enrolledOn(new Date(saoPauloDateOnly(now))) } } },
    },
    orderBy: [{ internalCode: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  if (rows.length > limit) throw new SourceError("Mais de 5000 turmas.", "read_too_many_rows");
  const labels = subset?.labels ?? (await catalogLabels(context));
  const teachers = await teacherReferences(
    context,
    rows.map((row) => row.id),
  );
  const startDay = (row: (typeof rows)[number]): string | null => {
    const fallback = row.semester.deletedAt ? null : row.semester.startDate;
    return (row.startDate ?? fallback)?.toISOString().slice(0, dateLength) ?? null;
  };
  const future = await futureOccupancy(
    context,
    rows.map((row) => ({ id: row.id, start: startDay(row) })),
  );
  return rows.map((row) => {
    const occupied = future.get(row.id) ?? row._count.enrollments;
    const vacancies = Math.max(0, row.capacity - occupied);
    const days = new Set(row.scheduleSlots.map((slot) => weekdayNames[slot.weekday]));
    return {
      ...dateFields(startDay(row)),
      turma: references.token(row.id),
      semestre: semesterLabel(row.semester),
      professor: teachers.get(row.id) ?? null,
      estagio: labels.stage(row.sharedStageId),
      trilha: labels.track(row.sharedStageId),
      situacao: row.status,
      capacidade: row.capacity,
      alunos: occupied,
      vagas: vacancies,
      tipo: row.scheduleType,
      formato: row.format,
      com_vaga: vacancies > 0,
      dias_da_turma: [...days].join(", ") || null,
    };
  });
}

export const classes: Source = {
  subject: "turmas",
  key: "lista_turmas",
  example: "estagio=E1",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Início da turma ou do semestre. Ocupação hoje ou no início futuro.",
  },
  meaning:
    "Turma por início da turma ou semestre. Alunos e vagas hoje ou, para turmas futuras, no início.",
  paths: ["classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    turma: field("Turma", classReference),
    semestre: field("Semestre", label),
    professor: field("Professor", teacher),
    estagio: field("Estágio", stage),
    trilha: field("Trilha", label),
    situacao: field(
      "Situação",
      category(Object.values(ClassStatus), { ACTIVE: "Ativo", ARCHIVED: "Arquivado" }),
    ),
    capacidade: field("Capacidade", quantity("seats")),
    alunos: field("Alunos", quantity("people")),
    vagas: field("Vagas", quantity("seats")),
    tipo: field(
      "Tipo",
      category(Object.values(ClassScheduleType), {
        REGULAR: "Regular",
        PERSONALIZED: "Personalizado",
        VIP: "VIP",
      }),
    ),
    formato: field(
      "Formato",
      category(Object.values(ClassFormat), { IN_PERSON: "Presencial", ONLINE: "On-line" }),
    ),
    com_vaga: field("Tem vaga", flag),
    dias_da_turma: field("Dias", weekdays),
  },
  query: classRows,
};
