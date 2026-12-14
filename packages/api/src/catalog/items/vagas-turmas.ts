import { defineCatalogItem, type Row, catalogSemester } from "../definition.js";
const PAGE_SIZE = 100;
export const vagasTurmas = defineCatalogItem({
  key: "vagas_turmas",
  title: "Ocupação atual das turmas",
  description:
    "Vagas ocupadas hoje e capacidade por turma do semestre escolhido, com entradas e saídas agendadas consideradas pela listagem.",
  provenance: { kind: "new-pending", read: "classes.list" },
  requires: [],
  period: "semester",
  dimensions: { turma: { label: "Turma", type: "category", source: "controlled" } },
  groupBy: { default: ["turma"], min: 1, max: 1 },
  filters: {},
  measures: {
    capacidade: { label: "Vagas totais", type: "number" },
    ocupadas: { label: "Ocupadas", type: "number" },
  },
  export: { listing: "Turmas" },
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const rows: Row[] = [];
    let page = 1;
    for (;;) {
      const result = await reads.classes.list({
        semesterIds: [periodId],
        page,
        pageSize: PAGE_SIZE,
      });
      for (const row of result.rows)
        rows.push({
          _modelClass: row.modelLabel ?? null,
          turma: row.portalClassName,
          capacidade: row.capacity,
          ocupadas: row.occupancy,
        });
      if (page >= result.pageCount) break;
      page++;
    }
    return { period, rows };
  },
});
