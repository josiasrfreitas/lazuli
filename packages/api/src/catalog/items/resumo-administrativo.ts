import { defineCatalogItem } from "../definition.js";

export const resumoAdministrativo = defineCatalogItem({
  key: "resumo_administrativo",
  title: "Resumo administrativo",
  description:
    "Alunos ativos hoje, ativos cadastrados neste mês e número de aulas agendadas sem chamada até agora. O critério de aula difere da fila de registros.",
  provenance: { kind: "new-pending", read: "dashboard.adminMetrics" },
  requires: [],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  groupSizeMeasure: "ativos",
  measures: {
    ativos: { label: "Alunos ativos", type: "number" },
    novos: { label: "Novos", type: "number" },
    sem_chamada: { label: "Sem chamada", type: "number" },
  },
  export: {},
  run: async (_request, reads) => {
    const { activeStudents, operationalWarnings } = await reads.dashboard.adminMetrics();
    return {
      period: { kind: "none" },
      rows: [
        {
          ativos: activeStudents.total,
          novos: activeStudents.newThisMonth,
          sem_chamada: operationalWarnings.totalUntakenSessions,
        },
      ],
    };
  },
});
