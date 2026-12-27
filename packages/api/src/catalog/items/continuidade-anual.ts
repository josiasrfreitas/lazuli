import { defineCatalogItem, catalogYear } from "../definition.js";

export const continuidadeAnual = defineCatalogItem({
  key: "continuidade_anual",
  title: "Continuidade anual",
  description:
    "Alunos elegíveis, com matrícula e com recusa sem matrícula no ano entre propostas vindas do ano anterior. Conta quem entrou em turma, mesmo sem contrato. Não mede rematrícula nem renovação de contrato.",
  provenance: { kind: "new-pending", read: "dashboard.schoolRetention" },
  requires: [],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: { ano: { label: "Ano (AAAA)" } },
  scalar: true,
  measures: {
    elegiveis: {
      label: "Elegíveis na continuidade anual",
      humanDescription:
        "São os alunos com proposta de continuidade do ano anterior para o ano escolhido.",
      type: "number",
    },
    matriculados: {
      label: "Matriculados",
      humanDescription:
        "São os alunos com proposta que entraram em turma no ano escolhido até a data de corte.",
      type: "number",
    },
    recusas: {
      label: "Recusas",
      humanDescription:
        "São os alunos que recusaram todas as propostas e não entraram em turma no ano escolhido até a data de corte.",
      type: "number",
    },
    corte: {
      label: "Corte",
      humanDescription: "É o último dia do ano escolhido ou hoje, se o ano ainda não terminou.",
      type: "date",
    },
  },
  export: {},
  run: async (request, reads) => {
    const { renewal, cutoff } = await reads.dashboard.schoolRetention({
      year: catalogYear(request),
    });
    return {
      period: { kind: "none" },
      rows: [
        {
          elegiveis: renewal.eligible,
          matriculados: renewal.enrolled,
          recusas: renewal.declined,
          corte: cutoff,
        },
      ],
    };
  },
});
