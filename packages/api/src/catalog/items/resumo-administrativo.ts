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
  scalar: true,
  measures: {
    ativos: {
      label: "Alunos ativos",
      humanDescription: "São os alunos com cadastro ativo hoje.",
      type: "number",
    },
    novos: {
      label: "Novos",
      humanDescription: "São os alunos ativos hoje que foram cadastrados neste mês.",
      type: "number",
    },
    sem_chamada: {
      label: "Sem chamada",
      humanDescription:
        "São as aulas agendadas que já deveriam ter chamada e continuam sem registro.",
      type: "number",
    },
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
