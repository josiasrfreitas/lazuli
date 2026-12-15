import { defineCatalogItem, CatalogInputError } from "../definition.js";
const MONTH_LENGTH = 7;
export const movimentoEscolar = defineCatalogItem({
  key: "movimento_escolar",
  title: "Movimento escolar e vínculos de leads",
  description:
    "No mês, cadastros de alunos, entradas em turma inclusive transferências, visitas realizadas, leads cadastrados e quantos já têm aluno vinculado, mesmo sem matrícula.",
  provenance: { kind: "new-pending", read: "dashboard.home" },
  requires: [],
  period: "none",
  dimensions: { mes: { label: "Mês", type: "date" } },
  groupBy: { default: ["mes"], min: 1, max: 1 },
  filters: { mes: { label: "Mês (AAAA-MM)" } },
  measures: {
    cadastros: {
      label: "Cadastros",
      humanDescription: "São os cadastros de alunos feitos no mês.",
      type: "number",
    },
    entradas: {
      label: "Entradas",
      humanDescription:
        "São as entradas em turma no mês até hoje, inclusive transferências. Um aluno pode ter mais de uma entrada.",
      type: "number",
    },
    experiencias: {
      label: "Visitas realizadas",
      humanDescription: "São as visitas realizadas no mês.",
      type: "number",
    },
    leads: {
      label: "Leads",
      humanDescription: "São os novos registros de interessados no mês.",
      type: "number",
    },
    vinculados: {
      label: "Com vínculo de aluno",
      humanDescription:
        "São os registros de interessados feitos no mês que já têm aluno vinculado, mesmo sem matrícula.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const month = request.filters.mes;
    if (
      month !== undefined &&
      (!/^20\d{2}-(0[1-9]|1[0-2])$/u.test(month) || month > request.today.slice(0, MONTH_LENGTH))
    )
      throw new CatalogInputError("Informe um mês até o atual (AAAA-MM).");
    const { school, leadConversion } = await reads.dashboard.home({ month });
    return {
      period: { kind: "none" },
      rows: [
        {
          mes: school.month,
          cadastros: school.students.value,
          entradas: school.enrollments.value,
          experiencias: school.trials.value,
          leads: leadConversion.leads,
          vinculados: leadConversion.converted,
        },
      ],
    };
  },
});
