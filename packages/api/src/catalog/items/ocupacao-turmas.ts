import { defineCatalogItem, catalogYear } from "../definition.js";

export const ocupacaoTurmas = defineCatalogItem({
  key: "ocupacao_turmas",
  title: "Ocupação e atividade por turma",
  description:
    "Vagas totais e alunos ativos por turma no ano até hoje ou fim do período, aulas pendentes, presenças e marcações do ano até ontem.",
  provenance: { kind: "new-pending", read: "dashboard.teachingActivity" },
  requires: [],
  period: "none",
  dimensions: { turma: { label: "Turma", type: "category", source: "controlled" } },
  groupBy: { default: ["turma"], min: 1, max: 1 },
  filters: { ano: { label: "Ano (AAAA)" } },
  measures: {
    ativos: {
      label: "Alunos matriculados na turma",
      humanDescription:
        "São os alunos da turma hoje ou no último dia do semestre, se ele já terminou. Cada aluno conta uma vez.",
      type: "number",
    },
    capacidade: {
      label: "Vagas totais",
      humanDescription: "É a capacidade total da turma, incluindo as vagas ocupadas.",
      type: "number",
    },
    pendencias: {
      label: "Aulas pendentes",
      humanDescription:
        "São as aulas da turma sem chamada confirmada no ano até ontem. Aulas canceladas ficam de fora.",
      type: "number",
    },
    presencas: {
      label: "Presenças",
      humanDescription: "São as presenças da turma no ano até ontem.",
      type: "number",
    },
    marcacoes: {
      label: "Marcações",
      humanDescription: "É a soma das presenças e faltas da turma no ano até ontem.",
      type: "number",
    },
  },
  export: { listing: "Turmas" },
  run: async (request, reads) => {
    const data = await reads.dashboard.teachingActivity({ year: catalogYear(request) });
    return {
      period: { kind: "none" },
      rows: data.map((row) => ({
        _modelClass: row.modelLabel ?? null,
        turma: row.name,
        ativos: row.active,
        capacidade: row.capacity,
        pendencias: row.pending,
        presencas: row.present,
        marcacoes: row.marked,
      })),
    };
  },
});
