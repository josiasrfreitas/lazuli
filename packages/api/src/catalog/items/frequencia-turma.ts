import { defineCatalogItem, catalogYear } from "../definition.js";

export const frequenciaTurma = defineCatalogItem({
  key: "frequencia_turma",
  title: "Frequência semanal por turma",
  description:
    "Presenças e marcações confirmadas por turma e semana no ano até hoje, sem compensar reposições.",
  provenance: { kind: "mirrors", read: "dashboard.weeklyAttendance" },
  requires: [],
  period: "none",
  dimensions: {
    turma: { label: "Turma", type: "category", source: "controlled" },
    semana: { label: "Semana", type: "date" },
  },
  groupBy: { default: ["turma", "semana"], min: 2, max: 2 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    presencas: {
      label: "Presenças",
      humanDescription:
        "São as presenças confirmadas da turma na semana. Reposições não compensam faltas.",
      type: "number",
    },
    marcacoes: {
      label: "Marcações",
      humanDescription: "É a soma das presenças e faltas confirmadas da turma na semana.",
      type: "number",
    },
  },
  export: { listing: "Turmas" },
  run: async (request, reads) => {
    const rows = await reads.dashboard.weeklyAttendance({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: rows.map((row) => ({
        _modelClass: row.modelLabel ?? null,
        turma: row.className,
        semana: row.week,
        presencas: row.present,
        marcacoes: row.marked,
      })),
    };
  },
});
