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

export const snapshotQuestions = [
  { question: "Quantos alunos estão sem turma?", groupBy: ["turma"], measures: ["aluno.total"] },
  { question: "Quantos alunos novos este mês?", groupBy: ["entrada"], measures: ["aluno.total"] },
  {
    question: "Alunos ativos por faixa etária",
    groupBy: ["faixa_etaria"],
    measures: ["aluno.total"],
  },
  {
    question: "Quantos aguardam turma regular por estágio?",
    groupBy: ["situacao", "estagio"],
    measures: ["interessado.alunos"],
  },
  { question: "Quantos alunos ativos há hoje?", groupBy: [], measures: ["aluno.total"] },
  {
    question: "Quantos pedidos de alocação estão pendentes?",
    groupBy: [],
    measures: ["interessado.total"],
  },
  {
    question: "Quantos alunos ativos não têm contrato?",
    groupBy: ["contrato"],
    measures: ["aluno.total"],
  },
  {
    question: "Alunos por estágio e trilha",
    groupBy: ["estagio", "trilha"],
    measures: ["aluno.total"],
  },
  {
    question: "Fila por horário e formato",
    groupBy: ["horario", "formato"],
    measures: ["interessado.total"],
  },
  {
    question: "Quantos alunos estão em turma por faixa etária?",
    groupBy: ["situacao_turma", "faixa_etaria"],
    measures: ["aluno.total"],
  },
].map(({ question, groupBy, measures }) => ({
  question,
  input: { facts: [measures[0]!.split(".")[0]!], groupBy, measures },
}));
