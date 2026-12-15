import { defineCatalogItem } from "../definition.js";

export const filaEVagas = defineCatalogItem({
  key: "fila_e_vagas",
  title: "Fila e vagas por estágio e formato",
  description:
    "Fila de hoje e vagas do semestre indicado por estágio e formato. No recesso, considera o próximo semestre e desconta entradas agendadas. Sem semestre cadastrado, não há oferta para consultar.",
  provenance: { kind: "new-pending", read: "dashboard.placementDemand" },
  requires: [],
  period: "none",
  dimensions: {
    semestre: { label: "Vagas do semestre", type: "category", source: "controlled" },
    estagio: { label: "Estágio", type: "category", source: "controlled" },
    formato: { label: "Formato", type: "category", source: "controlled" },
  },
  groupBy: { default: ["semestre", "estagio", "formato"], min: 3, max: 3 },
  filters: {},
  measures: {
    fila: {
      label: "Fila",
      humanDescription:
        "São os pedidos que aguardam vaga hoje nesse estágio e formato. Cada pedido conta uma vez.",
      type: "number",
    },
    vagas: {
      label: "Vagas",
      humanDescription:
        "São as vagas disponíveis no semestre considerado. No recesso, a conta usa o próximo semestre e desconta entradas agendadas.",
      type: "number",
    },
  },
  export: {},
  run: async (_request, reads) => {
    const data = await reads.dashboard.placementDemand();
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({
        semestre: row.semesterName ?? "Sem semestre cadastrado",
        estagio: row.stage,
        formato: row.format,
        fila: row.waiting,
        vagas: row.seats,
      })),
    };
  },
});
