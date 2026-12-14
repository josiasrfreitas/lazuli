import { defineCatalogItem, catalogYear } from "../definition.js";

export const perdasPeriodo = defineCatalogItem({
  key: "perdas_periodo",
  title: "Perdas da base inicial",
  description:
    "Alunos na abertura de cada período do ano e quantos saíram por desistência sem vínculo ativo no corte. Não mede a virada entre semestres.",
  provenance: { kind: "new-pending", read: "dashboard.schoolRetention" },
  requires: [],
  period: "none",
  dimensions: { periodo: { label: "Período", type: "category", source: "free-text" } },
  groupBy: { default: ["periodo"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  groupSizeMeasure: "base",
  measures: {
    base: { label: "Base", type: "number" },
    perdas: { label: "Perdas", type: "number" },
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
