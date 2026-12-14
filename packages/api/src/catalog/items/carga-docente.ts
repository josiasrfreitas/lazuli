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
    docente: { label: "Docente", type: "text", identifiesPerson: true },
    turmas: { label: "Turmas", type: "number" },
    aulas_previstas: { label: "Aulas previstas (min)", type: "number" },
    aulas_dadas: { label: "Aulas realizadas (min)", type: "number" },
    atendimentos_previstos: { label: "Atendimentos previstos (min)", type: "number" },
    atendimentos_realizados: { label: "Atendimentos realizados (min)", type: "number" },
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
