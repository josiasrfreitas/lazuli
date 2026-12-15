import { defineCatalogItem, type Row } from "../definition.js";

export const cargaDocente = defineCatalogItem({
  key: "carga_docente",
  title: "Carga docente do mês",
  description:
    "Turmas atuais por professor, minutos previstos e realizados de aulas e atendimentos no mês corrente. Não mede jornada contratual.",
  provenance: { kind: "new-pending", read: "teachers.list" },
  requires: ["staff-records", "teacher-performance"],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  measures: {
    docente: {
      label: "Docente",
      humanDescription: "É o professor responsável pelas atividades da linha.",
      type: "text",
      identifiesPerson: true,
    },
    turmas: {
      label: "Turmas",
      humanDescription: "É a quantidade de turmas atuais do professor.",
      type: "number",
    },
    aulas_previstas: {
      label: "Aulas previstas (min)",
      humanDescription: "São os minutos de aula previstos para este mês.",
      type: "number",
    },
    aulas_dadas: {
      label: "Aulas realizadas (min)",
      humanDescription: "São os minutos de aula já realizados neste mês.",
      type: "number",
    },
    atendimentos_previstos: {
      label: "Atendimentos previstos (min)",
      humanDescription: "São os minutos de atendimento previstos para este mês.",
      type: "number",
    },
    atendimentos_realizados: {
      label: "Atendimentos realizados (min)",
      humanDescription: "São os minutos de atendimento já realizados neste mês.",
      type: "number",
    },
  },
  export: { listing: "Docentes" },
  run: async (_request, reads) => {
    const rows: Row[] = [];
    let page = 1;
    for (;;) {
      const result = await reads.teachers.list({ page });
      for (const teacher of result.rows)
        rows.push({
          docente: teacher.name,
          turmas: teacher.classCount,
          aulas_previstas: teacher.monthlyHours.plannedMinutes,
          aulas_dadas: teacher.monthlyHours.completedMinutes,
          atendimentos_previstos: teacher.appointmentHours.plannedMinutes,
          atendimentos_realizados: teacher.appointmentHours.completedMinutes,
        });
      if (page >= result.pageCount) break;
      page++;
    }
    return { period: { kind: "none" }, rows };
  },
});
