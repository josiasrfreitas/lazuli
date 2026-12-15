import { defineCatalogItem, catalogSemester } from "../definition.js";

export const frequenciaSemanal = defineCatalogItem({
  key: "frequencia_semanal",
  title: "Frequência semanal do semestre",
  description:
    "Presenças e marcações confirmadas por semana do semestre e faixa etária ou professor, sem compensar reposições.",
  provenance: { kind: "mirrors", read: "dashboard.pedagogicalIndicators" },
  requires: [],
  period: "semester",
  dimensions: {
    faixa_etaria: { label: "Faixa etária", type: "category", source: "controlled" },
    professor: {
      label: "Professor",
      type: "text",
      identifiesPerson: true,
      requires: ["teacher-performance"],
    },
  },
  groupBy: { default: ["faixa_etaria"], min: 1, max: 1 },
  filters: {},
  measures: {
    semana: {
      label: "Semana",
      humanDescription: "É a semana do semestre a que se referem as chamadas.",
      type: "date",
    },
    presencas: {
      label: "Presenças",
      humanDescription: "São as presenças confirmadas na semana. Reposições não compensam faltas.",
      type: "number",
    },
    marcacoes: {
      label: "Marcações",
      humanDescription: "É a soma das presenças e faltas confirmadas na semana.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const dimension = request.groupBy[0]!;
    const { groups, weekly } = await reads.dashboard.pedagogicalIndicators({
      periodId,
      group: dimension === "professor" ? "teacher" : "age",
    });
    return {
      period,
      rows: weekly.map((row) => ({
        [dimension]: groups.find((group) => group.id === row.groupId)!.label,
        semana: row.week,
        presencas: row.present,
        marcacoes: row.marked,
      })),
    };
  },
});
