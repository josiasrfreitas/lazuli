import { defineCatalogItem, catalogYear } from "../definition.js";

export const conversaoLeads = defineCatalogItem({
  key: "conversao_leads",
  title: "Conversão de leads em matrícula",
  description:
    "Leads cadastrados no ano ou trimestre e quantos têm entrada em turma até hoje, por origem e responsável atual. Vínculo de aluno sozinho não conta.",
  provenance: { kind: "new-pending", read: "dashboard.leadPerformance" },
  requires: [],
  period: "none",
  dimensions: {
    origem: { label: "Origem", type: "category", source: "free-text" },
    responsavel: { label: "Responsável", type: "text", identifiesPerson: true },
  },
  groupBy: { default: ["origem", "responsavel"], min: 2, max: 2 },
  filters: {
    ano: { label: "Ano (AAAA)" },
    trimestre: { label: "Trimestre de cadastro", values: ["1", "2", "3", "4"] },
  },
  measures: {
    leads: {
      label: "Leads",
      humanDescription:
        "São os interessados cadastrados no período, pela origem e pelo responsável atual.",
      type: "number",
    },
    matriculas: {
      label: "Matrículas",
      humanDescription:
        "São os interessados desse período que entraram em turma até hoje. Só ter cadastro de aluno não basta.",
      type: "number",
    },
  },
  export: { listing: "Leads" },
  run: async (request, reads) => {
    const quarter = request.filters.trimestre ? Number(request.filters.trimestre) : undefined;
    const data = await reads.dashboard.leadPerformance({ year: catalogYear(request), quarter });
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({
        origem: row.source,
        responsavel: row.owner,
        leads: row.leads,
        matriculas: row.enrolled,
      })),
    };
  },
});
