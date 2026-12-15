import { defineCatalogItem } from "../definition.js";

export const aulasSemRegistro = defineCatalogItem({
  key: "aulas_sem_registro",
  title: "Aulas pendentes por professor",
  description:
    "Aulas encerradas há pelo menos três dias sem registro hoje por professor, com contagens por prioridade.",
  provenance: { kind: "new-pending", read: "dashboard.pendingLessonSummaries" },
  requires: ["teacher-performance"],
  period: "none",
  dimensions: {
    professor: {
      label: "Professor",
      type: "text",
      identifiesPerson: true,
      requires: ["teacher-performance"],
    },
  },
  groupBy: { default: ["professor"], min: 1, max: 1 },
  filters: {},
  measures: {
    total: {
      label: "Total",
      humanDescription:
        "São as aulas sem registro completo que terminaram há pelo menos três dias.",
      type: "number",
    },
    prioridade_alta: {
      label: "Prioridade alta",
      humanDescription: "São as aulas sem registro completo há sete dias ou mais.",
      type: "number",
    },
    prioridade_baixa: {
      label: "Prioridade baixa",
      humanDescription: "São as aulas sem registro completo há três a seis dias.",
      type: "number",
    },
  },
  export: {},
  run: async (_request, reads) => {
    const data = await reads.dashboard.pendingLessonSummaries();
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({
        professor: row.teacherName,
        total: row.total,
        prioridade_alta: row.high,
        prioridade_baixa: row.low,
      })),
    };
  },
});
