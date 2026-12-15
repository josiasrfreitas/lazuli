import { defineCatalogItem, catalogSemester } from "../definition.js";

export const coberturaIndicadores = defineCatalogItem({
  key: "cobertura_indicadores",
  title: "Cobertura dos indicadores",
  description:
    "Número de alunos do semestre com dados de frequência, notas, saúde ou observação de ocorrências e base total por faixa etária ou professor.",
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
    alunos: {
      label: "Alunos",
      humanDescription: "São os alunos do grupo no semestre, mesmo sem avaliações.",
      type: "number",
    },
    com_chamada: {
      label: "Com chamada",
      humanDescription: "São os alunos com pelo menos uma presença ou falta registrada.",
      type: "number",
    },
    com_notas: {
      label: "Com notas",
      humanDescription: "São os alunos com nota disponível para calcular a média.",
      type: "number",
    },
    com_indice: {
      label: "Com índice",
      humanDescription:
        "São os alunos com dados suficientes para calcular o índice de saúde escolar.",
      type: "number",
    },
    observados: {
      label: "Observados",
      humanDescription:
        "São os alunos com alguma marcação de chamada ou ocorrência. Não é preciso ter uma ocorrência para entrar na conta.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const dimension = request.groupBy[0]!;
    const { groups } = await reads.dashboard.pedagogicalIndicators({
      periodId,
      group: dimension === "professor" ? "teacher" : "age",
    });
    return {
      period,
      rows: groups.map((group) => ({
        [dimension]: group.label,
        alunos: group.base,
        com_chamada: group.attendance.covered,
        com_notas: group.grades.covered,
        com_indice: group.score.covered,
        observados: group.occurrences.covered,
      })),
    };
  },
});
