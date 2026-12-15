import { defineCatalogItem, catalogYear } from "../definition.js";

export const matriculasLeads = defineCatalogItem({
  key: "matriculas_leads",
  title: "Matrículas de leads por mês",
  description:
    "Entradas em turma de leads de qualquer safra por mês de entrada e responsável no ano, até hoje. Não conta cadastros de alunos.",
  provenance: { kind: "new-pending", read: "dashboard.enrollmentProduction" },
  requires: [],
  period: "none",
  dimensions: {
    mes: { label: "Mês", type: "date" },
    responsavel: { label: "Responsável", type: "text", identifiesPerson: true },
  },
  groupBy: { default: ["mes", "responsavel"], min: 2, max: 2 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    matriculas: {
      label: "Matrículas",
      humanDescription:
        "São os registros de interessados com entrada em turma no mês, até hoje. Vale a data da entrada, mesmo que o registro seja de outro mês.",
      type: "number",
    },
  },
  export: { listing: "Leads" },
  run: async (request, reads) => {
    const data = await reads.dashboard.enrollmentProduction({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({ mes: row.month, responsavel: row.owner, matriculas: row.count })),
    };
  },
});
