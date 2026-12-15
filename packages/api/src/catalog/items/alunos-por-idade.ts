import { defineCatalogItem } from "../definition.js";

export const alunosPorIdade = defineCatalogItem({
  key: "alunos_por_idade",
  title: "Alunos ativos por faixa etária",
  description:
    "Alunos ativos hoje por idade atual, incluindo idade desconhecida. A base não é a lista de matrículas do semestre.",
  provenance: { kind: "new-pending", read: "dashboard.home" },
  requires: [],
  period: "none",
  dimensions: { faixa_etaria: { label: "Faixa etária", type: "category", source: "controlled" } },
  groupBy: { default: ["faixa_etaria"], min: 1, max: 1 },
  filters: {},
  measures: {
    alunos: {
      label: "Alunos",
      humanDescription:
        "São os alunos ativos hoje, pela idade atual. Quem não tem idade informada também entra.",
      type: "number",
    },
  },
  export: { listing: "Alunos" },
  run: async (_request, reads) => {
    const data = await reads.dashboard.home();
    return {
      period: { kind: "none" },
      rows: data.studentAges.map((row) => ({ faixa_etaria: row.label, alunos: row.count })),
    };
  },
});
