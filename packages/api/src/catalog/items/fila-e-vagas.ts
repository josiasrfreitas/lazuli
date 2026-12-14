import { defineCatalogItem } from "../definition.js";

export const filaEVagas = defineCatalogItem({
  key: "fila_e_vagas",
  title: "Fila e vagas por estágio e formato",
  description:
    "Quantidade de interessados aguardando e de vagas livres hoje por estágio e formato, sem projetar novas turmas.",
  provenance: { kind: "new-pending", read: "dashboard.placementDemand" },
  requires: [],
  period: "none",
  dimensions: {
    estagio: { label: "Estágio", type: "category", source: "controlled" },
    formato: { label: "Formato", type: "category", source: "controlled" },
  },
  groupBy: { default: ["estagio", "formato"], min: 2, max: 2 },
  filters: {},
  measures: { fila: { label: "Fila", type: "number" }, vagas: { label: "Vagas", type: "number" } },
  export: {},
  run: async (_request, reads) => {
    const data = await reads.dashboard.placementDemand();
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({
        estagio: row.stage,
        formato: row.format,
        fila: row.waiting,
        vagas: row.seats,
      })),
    };
  },
});
