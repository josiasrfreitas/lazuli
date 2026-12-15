import { defineCatalogItem, catalogSemester } from "../definition.js";

export const demandaPorEstagio = defineCatalogItem({
  key: "demanda_por_estagio",
  title: "Demanda por estágio",
  description:
    "Pessoas na fila regular hoje e com modalidade indefinida hoje, além de alunos que entraram em PPT no semestre, por estágio.",
  provenance: { kind: "mirrors", read: "dashboard.pedagogicalDemand" },
  requires: [],
  period: "semester",
  dimensions: { estagio: { label: "Estágio", type: "category", source: "controlled" } },
  groupBy: { default: ["estagio"], min: 1, max: 1 },
  filters: {},
  measures: {
    fila_regular: {
      label: "Fila regular",
      humanDescription:
        "São os pedidos de vaga regular em espera hoje nesse estágio. Cada aluno conta uma vez e cada pedido sem aluno vinculado conta separadamente.",
      type: "number",
    },
    nao_informada: {
      label: "Modalidade não informada",
      humanDescription:
        "São os pedidos em espera hoje sem modalidade informada nesse estágio. Cada aluno conta uma vez e cada pedido sem aluno vinculado conta separadamente.",
      type: "number",
    },
    entradas_ppt: {
      label: "Entradas em PPT",
      humanDescription:
        "São os alunos que entraram em PPT nesse estágio no semestre, até hoje. Cada aluno conta uma vez por estágio.",
      type: "number",
    },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const { rows } = await reads.dashboard.pedagogicalDemand({ periodId });
    return {
      period,
      rows: rows.map((row) => ({
        estagio: row.label,
        fila_regular: row.waiting,
        nao_informada: row.unspecified,
        entradas_ppt: row.ppt,
      })),
    };
  },
});
