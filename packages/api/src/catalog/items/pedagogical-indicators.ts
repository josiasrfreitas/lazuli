import { catalogSemester, defineCatalogItem, type Row } from "../definition.js";

/**
 * Mirrors `dashboard.pedagogicalIndicators`, the "Indicadores" panel of the pedagogical
 * dashboard: one row per group of the semester's roster. Grouping by teacher ranks teachers, so it
 * requires `teacher-performance` here exactly as the procedure does, and the teacher's name
 * identifies a person: it never reaches the model.
 */
export const pedagogicalIndicators = defineCatalogItem({
  key: "indicadores_pedagogicos",
  title: "Indicadores pedagógicos do semestre",
  description:
    "Alunos do semestre com frequência (%), nota média, saúde média (0–100) e ocorrências, por faixa etária ou por professor.",
  provenance: { kind: "mirrors", read: "dashboard.pedagogicalIndicators" },
  requires: [],
  period: "semester",
  dimensions: {
    faixa_etaria: { label: "Faixa etária", type: "category", source: "controlled" },
    professor: {
      label: "Professor(a)",
      type: "text",
      identifiesPerson: true,
      requires: ["teacher-performance"],
    },
  },
  groupBy: { default: ["faixa_etaria"], min: 1, max: 1 },
  filters: {},
  groupSizeMeasure: "alunos",
  measures: {
    alunos: { label: "Alunos", type: "number", additive: true },
    frequencia_pct: { label: "Frequência", type: "percent" },
    nota_media: { label: "Nota média", type: "number" },
    saude_media: { label: "Saúde média", type: "number" },
    ocorrencias: { label: "Ocorrências", type: "number", additive: true },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const dimension = request.groupBy[0]!;
    const { groups } = await reads.dashboard.pedagogicalIndicators({
      periodId,
      group: dimension === "professor" ? "teacher" : "age",
    });
    const rows: Row[] = groups.map((group) => ({
      [dimension]: group.label,
      alunos: group.base,
      frequencia_pct: group.attendance.value,
      nota_media: group.grades.value,
      saude_media: group.score.value,
      ocorrencias: group.occurrences.value,
    }));
    return {
      rows,
      period,
    };
  },
});
