import { defineCatalogItem, catalogSemester } from "../definition.js";

export const composicaoSaude = defineCatalogItem({
  key: "composicao_saude",
  title: "Composição da saúde pedagógica",
  description:
    "Valor médio (0–100) e peso de cada componente da saúde no semestre por faixa etária ou professor. A frequência do índice inclui reposições.",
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
    componente: {
      label: "Componente",
      humanDescription: "É o aspecto da vida escolar avaliado no índice de saúde.",
      type: "category",
      source: "controlled",
    },
    valor: {
      label: "Valor",
      humanDescription:
        "É a pontuação média desse aspecto, de zero a cem. Só entram alunos com pontuação disponível.",
      type: "number",
    },
    peso: {
      label: "Peso",
      humanDescription: "É quanto esse aspecto pesa no cálculo da saúde escolar.",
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
      rows: groups.flatMap((group) =>
        group.components.map((part) => ({
          [dimension]: group.label,
          componente: part.key,
          valor: part.value,
          peso: part.weight,
        })),
      ),
    };
  },
});
