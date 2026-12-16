import { classListInputSchema } from "@lazuli/validators";
import { listClasses } from "../../classes/read.js";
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
export async function classRows({ tx, now, references }: ReadContext): Promise<ClassRow[]> {
  const { rows, total } = await listClasses({
    database: tx,
    now,
    values: { ...classListInputSchema.parse({}), pageSize: limit + 1 },
  });
  if (total > limit) throw new SourceError("Mais de 5000 turmas.");
  const missing = rows.filter((row) => !row.startDate).map((row) => row.semesterId);
  const periods =
    missing.length > 0
      ? await tx.period.findMany({
          where: { deletedAt: null, id: { in: missing } },
          select: { id: true, startDate: true },
        })
      : [];
  const starts = new Map(periods.map((period) => [period.id, period.startDate]));
  const slots = rows.reduce((sum, row) => sum + row.scheduleSlots.length, 0);
  if (slots > limit)
    throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
  const startDay = (row: (typeof rows)[number]): string | null =>
    (row.startDate ?? starts.get(row.semesterId))?.toISOString().slice(0, dateLength) ?? null;
  return rows.map((row) => {
    const vacancies = Math.max(0, row.capacity - row.occupancy);
    const days = new Set(
      row.scheduleSlots.map((slot) => weekdayLabels[weekdayIndex[slot.weekday]]),
    );
    return {
      ...dateFields(startDay(row)),
      turma: references.token(row.id),
      semestre: row.semester.name,
      professor: row.currentTeacher ? references.token(row.currentTeacher.id) : null,
      estagio: row.sharedStage?.internalCode ?? null,
      trilha: row.sharedStage?.track.name ?? null,
      situacao: row.status,
      capacidade: row.capacity,
      alunos: row.occupancy,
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
