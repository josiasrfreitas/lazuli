import { defineCatalogItem, type Row } from "../definition.js";

export const pagamentoContratos = defineCatalogItem({
  key: "pagamento_contratos",
  title: "Parcelas por contrato",
  description:
    "Quantidade de parcelas totais, pagas, dispensadas e canceladas por contrato na posição de hoje, com aluno e pagador. Não indica valor recebido.",
  provenance: { kind: "new-pending", read: "finance.listContracts" },
  requires: ["contracts-receivables"],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {},
  measures: {
    aluno: {
      label: "Aluno",
      humanDescription: "É o aluno atendido pelo contrato.",
      type: "text",
      identifiesPerson: true,
    },
    pagador: {
      label: "Pagador",
      humanDescription: "É a pessoa responsável pelos pagamentos do contrato.",
      type: "text",
      identifiesPerson: true,
    },
    inicio: { label: "Início", humanDescription: "É a data de início do contrato.", type: "date" },
    fim: { label: "Fim", humanDescription: "É a data de término do contrato.", type: "date" },
    parcelas: {
      label: "Parcelas",
      humanDescription: "É a quantidade total de parcelas do contrato.",
      type: "number",
    },
    pagas: {
      label: "Pagas",
      humanDescription: "São as parcelas que constam como pagas hoje.",
      type: "number",
    },
    dispensadas: {
      label: "Dispensadas",
      humanDescription: "São as parcelas que a escola dispensou do pagamento.",
      type: "number",
    },
    canceladas: {
      label: "Canceladas",
      humanDescription: "São as parcelas canceladas do contrato.",
      type: "number",
    },
  },
  export: { listing: "Contratos" },
  run: async (_request, reads) => {
    const rows: Row[] = [];
    let page = 1;
    for (;;) {
      const result = await reads.finance.listContracts({ page });
      for (const row of result.rows)
        rows.push({
          aluno: row.student.fullName,
          pagador: row.payer.name,
          inicio: row.startsOn,
          fim: row.endsOn,
          parcelas: row.paymentProgress.total,
          pagas: row.paymentProgress.paid,
          dispensadas: row.paymentProgress.waived,
          canceladas: row.paymentProgress.cancelled,
        });
      if (page * result.pageSize >= result.total) break;
      page++;
    }
    return { period: { kind: "none" }, rows };
  },
});
