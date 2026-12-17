import { trackLabeler, stageLabel, semesterLabel } from "./labels.js";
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
  reference,
  teacher,
  quantity,
  weekdays,
  flag,
  SourceError,
  limit,
  weekdayLabels,
  type ReadContext,
  type Source,
} from "./contract.js";

const weekdayIndex = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
} as const;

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

/** Student reads use just the classes behind the selected enrollments. */
export async function classRows(context: ReadContext, ids?: string[]): Promise<ClassRow[]> {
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
      sharedStage: {
        select: {
          id: true,
          internalCode: true,
          track: { select: { id: true, name: true, productLine: { select: { key: true } } } },
        },
      },
      scheduleSlots: {
        where: { deletedAt: null },
        select: { weekday: true },
        orderBy: [{ weekday: "asc" }, { startTime: "asc" }],
      },
      _count: { select: { enrollments: { where: enrolledOn(new Date(saoPauloDateOnly(now))) } } },
    },
    orderBy: [{ internalCode: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  if (rows.length > limit) throw new SourceError("Mais de 5000 turmas.");
  const trackLabel = await trackLabeler(references);
  const teachers = await teacherReferences(
    context,
    rows.map((row) => row.id),
  );
  const startDay = (row: (typeof rows)[number]): string | null => {
    const fallback = row.semester.deletedAt ? null : row.semester.startDate;
    return (row.startDate ?? fallback)?.toISOString().slice(0, dateLength) ?? null;
  };
  return rows.map((row) => {
    const vacancies = Math.max(0, row.capacity - row._count.enrollments);
    const days = new Set(
      row.scheduleSlots.map((slot) => weekdayLabels[weekdayIndex[slot.weekday]]),
    );
    return {
      ...dateFields(startDay(row)),
      turma: references.token(row.id),
      semestre: semesterLabel(row.semester),
      professor: teachers.get(row.id) ?? null,
      estagio: stageLabel(references, row.sharedStage),
      trilha: trackLabel(row.sharedStage?.track),
      situacao: row.status,
      capacidade: row.capacity,
      alunos: row._count.enrollments,
      vagas: vacancies,
      tipo: row.scheduleType,
      formato: row.format,
      com_vaga: vacancies > 0,
      dias_da_turma: [...days].join(", ") || null,
    };
  });
}

export const classes: Source = {
  key: "lista_turmas",
  example: "estagio=E1",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Início da turma ou do semestre. Ocupação de hoje.",
  },
  meaning: "Turma de qualquer semestre por início da turma ou do semestre, ocupação hoje.",
  paths: ["classes.list"],
  capabilities: [],
  columns: {
    data: day,
    mes: month,
    turma: reference,
    semestre: label,
    professor: teacher,
    estagio: stage,
    trilha: label,
    situacao: label,
    capacidade: quantity("seats"),
    alunos: quantity("people"),
    vagas: quantity("seats"),
    tipo: label,
    formato: label,
    com_vaga: flag,
    dias_da_turma: weekdays,
  },
  query: classRows,
};
