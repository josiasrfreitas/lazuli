import { defineCatalogItem, catalogYear } from "../definition.js";

export const perdasPeriodo = defineCatalogItem({
  key: "perdas_periodo",
  title: "Perdas da base inicial",
  description:
    "Alunos na abertura de cada período do ano e quantos saíram por desistência sem vínculo ativo no corte. Não mede a virada entre semestres.",
  provenance: { kind: "new-pending", read: "dashboard.schoolRetention" },
  requires: [],
  period: "none",
  dimensions: { periodo: { label: "Período", type: "category", source: "controlled" } },
  groupBy: { default: ["periodo"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    base: {
      label: "Base",
      humanDescription: "São os alunos que estavam na escola na abertura do período.",
      type: "number",
    },
    perdas: {
      label: "Perdas",
      humanDescription:
        "São os alunos da base inicial que desistiram e ficaram sem matrícula ativa no fim do período ou hoje, se ele ainda estiver em andamento.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const data = await reads.dashboard.schoolRetention({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: data.periods.map((row) => ({ periodo: row.name, base: row.base, perdas: row.lost })),
    };
  },
});
