import { defineCatalogItem } from "../definition.js";

export const pendenciasEscola = defineCatalogItem({
  key: "pendencias_escola",
  title: "Pendências da escola e de admissão",
  description:
    "Casos pendentes hoje por fila escolar ou de admissão. Aulas e atendimentos separam recentes e históricos. Exclui filas financeiras.",
  provenance: { kind: "new-pending", read: "dashboard.home" },
  requires: [],
  period: "none",
  dimensions: { fila: { label: "Fila", type: "category", source: "controlled" } },
  groupBy: { default: ["fila"], min: 1, max: 1 },
  filters: {},
  measures: {
    casos: {
      label: "Casos",
      humanDescription:
        "São os casos que aguardam providência na fila de hoje. Filas financeiras ficam de fora.",
      type: "number",
    },
    historico: {
      label: "Histórico",
      humanDescription:
        "São as pendências antigas de aulas ou atendimentos que aparecem separadas das recentes.",
      type: "number",
    },
  },
  export: {},
  run: async (_request, reads) => {
    const { groups } = await reads.dashboard.home();
    return {
      period: { kind: "none" },
      rows: groups
        .filter((group) => group.area !== "finance")
        .map((group) => ({
          fila: group.title,
          casos: group.total,
          historico: group.historyTotal ?? null,
        })),
    };
  },
});
