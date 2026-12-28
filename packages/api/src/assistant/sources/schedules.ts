import { timeOnly } from "../../class-records/data.js";
import { shift, timeFields } from "./attendance.js";
import { catalogLabels } from "./labels.js";
import { classes, classRows } from "./classes.js";
import {
  day,
  month,
  flag,
  field,
  label,
  limit,
  SourceError,
  weekdayNames,
  weekdays,
  type Source,
} from "./contract.js";

const base = Object.fromEntries(
  Object.entries(classes.columns).filter(
    ([name]) => !["data", "mes", "dias_da_turma", "com_vaga"].includes(name),
  ),
);
export const schedules: Source = {
  key: "lista_horarios",
  subject: "horários",
  teacherMeaning: "Se o professor foi desligado e não há sucessor, a aula aparece sem professor.",
  meaning:
    "Grade semanal por início da turma. Vagas se repetem por horário. Para aulas em datas específicas use lista_aulas.",
  example: "dia=terça",
  date: classes.date,
  paths: classes.paths,
  capabilities: classes.capabilities,
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", weekdays),
    ...base,
    dia: field("Dia", weekdays),
    hora: field("Início", label),
    turno: shift,
    fim: field("Fim", label),
    com_vaga: field("Tem vaga", flag),
  },
  async query(context) {
    const { from, to } = context;
    const range = { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) };
    const slots = await context.tx.classScheduleSlot.findMany({
      where: {
        deletedAt: null,
        class: {
          deletedAt: null,
          ...((from || to) && {
            OR: [
              { startDate: range },
              { startDate: null, semester: { deletedAt: null, startDate: range } },
            ],
          }),
        },
      },
      take: limit + 1,
      select: { classId: true, weekday: true, startTime: true, endTime: true },
      orderBy: [{ weekday: "asc" }, { startTime: "asc" }, { id: "asc" }],
    });
    if (slots.length > limit)
      throw new SourceError(
        "Mais de 5000 horários. Restrinja o período com de e ate (AAAA-MM-DD).",
        "read_too_many_rows",
      );
    if (slots.length === 0) return [];
    const groups = await classRows(context, {
      ids: [...new Set(slots.map((slot) => slot.classId))],
      labels: await catalogLabels(context),
    });
    const byClass = new Map<string, typeof slots>();
    for (const slot of slots) {
      const key = context.references.token(slot.classId);
      const group = byClass.get(key) ?? [];
      group.push(slot);
      byClass.set(key, group);
    }
    return groups.flatMap((group) =>
      (byClass.get(group.turma) ?? []).map((slot) => ({
        data: group.data,
        mes: group.mes,
        dia_semana: weekdayNames[slot.weekday],
        turma: group.turma,
        semestre: group.semestre,
        professor: group.professor,
        estagio: group.estagio,
        trilha: group.trilha,
        situacao: group.situacao,
        capacidade: group.capacidade,
        alunos: group.alunos,
        vagas: group.vagas,
        tipo: group.tipo,
        formato: group.formato,
        dia: weekdayNames[slot.weekday],
        ...timeFields(timeOnly(slot.startTime)),
        fim: timeOnly(slot.endTime),
        com_vaga: group.com_vaga,
      })),
    );
  },
};
