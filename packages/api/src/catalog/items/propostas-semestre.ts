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
  groupSizeMeasure: "cadastrados",
  measures: {
    propostos: { label: "Propostos", type: "number" },
    cadastrados: { label: "Cadastrados", type: "number" },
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
