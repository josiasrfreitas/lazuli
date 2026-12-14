const period = { from: "2020-01", to: "2020-02" };
export const overdue = { column: "situacao", operator: "eq", value: "OVERDUE" };
export const questions = [
  { question: "receita por turma", groupBy: ["turma"], measures: ["parcela.previsto"] },
  { question: "ticket médio", groupBy: ["mes"], measures: ["parcela.ticket"] },
  {
    question: "receita e frequência por turma",
    groupBy: ["turma"],
    measures: ["parcela.previsto", "chamada.frequencia"],
  },
  {
    question: "quem tem frequência baixa e parcela atrasada",
    groupBy: ["aluno"],
    measures: ["parcela.saldo", "chamada.frequencia"],
    filters: [overdue],
  },
  {
    question: "média de frequência por faixa etária",
    groupBy: ["faixa_etaria"],
    measures: ["chamada.frequencia"],
  },
  {
    question: "crescimento da receita mês a mês",
    groupBy: ["mes"],
    measures: ["parcela.previsto"],
  },
].map(({ question, groupBy, measures, filters }) => ({
  question,
  input: { dataset: "recebiveis", period, groupBy, measures, filters: filters ?? [] },
}));
