import { defineCatalogItem, catalogSemester } from "../definition.js";

export const propostasSemestre = defineCatalogItem({
  key: "propostas_semestre",
  title: "Alunos com proposta de turma",
  description:
    "Alunos distintos com proposta no semestre e total de alunos cadastrados sem exclusão, inclusive inativos. Proposta não é confirmação.",
  provenance: { kind: "new-pending", read: "semesterOrganization.detail" },
  requires: [],
  period: "semester",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  scalar: true,
  measures: {
    propostos: {
      label: "Propostos",
      humanDescription:
        "São os alunos com proposta para o semestre. Cada um conta uma vez, mesmo sem confirmação.",
      type: "number",
    },
    cadastrados: {
      label: "Cadastrados",
      humanDescription:
        "São todos os alunos cadastrados, inclusive inativos. Cadastros apagados ficam de fora.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const data = await reads.semesterOrganization.detail({ semesterId: periodId });
    return {
      period,
      rows: [{ propostos: data.studentsProposed, cadastrados: data.studentsTotal }],
    };
  },
});
