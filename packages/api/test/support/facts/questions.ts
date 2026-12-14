const revenue = { fn: "sum", field: "parcela.previsto" } as const;
const attendance = { fn: "avg", field: "chamada.frequencia" } as const;
export const questions = [
  { question: "receita por turma", request: { dimension: "turma", expressions: [revenue] } },
  {
    question: "ticket médio",
    request: {
      dimension: "total",
      expressions: [
        { fn: "div", left: revenue, right: { fn: "count_distinct", field: "parcela.pagador" } },
      ],
    },
  },
  {
    question: "receita e frequência por turma",
    request: { dimension: "turma", expressions: [revenue, attendance] },
  },
  {
    question: "quem tem frequência baixa e parcela atrasada",
    request: {
      dimension: "aluno",
      expressions: [{ fn: "sum", field: "parcela.saldo" }, attendance],
      overdue: true,
      below: 0.75,
    },
  },
  {
    question: "média de frequência por faixa etária",
    request: { dimension: "faixa", expressions: [attendance] },
  },
  {
    question: "crescimento da receita mês a mês",
    request: { dimension: "mes", expressions: [{ fn: "pct_change", arg: revenue }] },
  },
] as const;
