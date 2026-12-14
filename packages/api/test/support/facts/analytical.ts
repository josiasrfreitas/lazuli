import type { JsonValue } from "../../../src/agent-data/index.js";
const active = "matricula.ativos";
const revenue = "parcela.previsto";
const balance = "parcela.saldo";
const attendance = "chamada.frequencia";
const ticket = "parcela.ticket";
const overdue = { filters: [{ column: "situacao", operator: "eq", value: "OVERDUE" }] };
const change = (measure: string): Record<string, JsonValue> => ({
  expressions: [{ as: "variacao", expr: { fn: "pct_change", args: [measure] } }],
});
const share = (measure: string): Record<string, JsonValue> => ({
  expressions: [{ as: "participacao", expr: { fn: "share", args: [measure] } }],
});
type Example = {
  origin: string;
  adaptation: string;
  question: string;
  input: Record<string, JsonValue>;
};
function cut(
  ...args: [string, string, string, string[], string[], Record<string, JsonValue>?]
): Example {
  const [origin, adaptation, question, groupBy, measures, extra] = args;
  return { origin, adaptation, question, input: { groupBy, measures, ...extra } };
}
const total = "pendencia.total";
const days = "pendencia.dias_abertos";
function queue(value: string): Record<string, JsonValue> {
  return { column: "grupo", operator: "eq", value };
}
export const analytical = [
  cut("P1", "Fila de aulas", "Quantas aulas sem registro?", [], [total], {
    filters: [queue("Aulas sem registro")],
  }),
  cut("P2", "Tempo em aberto", "Quantas ocorrências pendentes há mais de 30 dias?", [], [total], {
    filters: [
      queue("Ocorrências pendentes"),
      { column: "dias_abertos", operator: "gt", value: 30 },
    ],
  }),
  cut("P3", "Vencimento no mês da pergunta", "Quantos contratos a renovar este mês?", [], [total], {
    filters: [
      queue("Contratos a renovar"),
      { column: "vencimento_mes", operator: "eq", value: "2020-03" },
    ],
  }),
  cut("P4", "Maior espera", "Qual a maior espera por grupo?", ["grupo"], [days], {
    expressions: [{ as: "maximo", expr: { fn: "max", args: [days] } }],
  }),
  cut("P5", "Documentos", "Quantos anexos cadastrais incompletos por turma?", ["turma"], [total], {
    filters: [queue("Anexos cadastrais incompletos")],
  }),
  cut(
    "P6",
    "Pessoas",
    "Quantos alunos são afetados por estágio?",
    ["estagio"],
    ["pendencia.alunos_afetados"],
  ),
  cut(
    "P7",
    "Prioridade",
    "Quantas pendências por urgência e grupo?",
    ["urgencia", "grupo"],
    [total],
  ),
  cut("P8", "Faixas", "Quantas pendências por faixa de tempo em aberto?", ["idade_faixa"], [total]),
  cut(
    "P9",
    "Docente",
    "Quantas aulas sem registro por docente?",
    ["docente_responsavel"],
    [total],
    { filters: [queue("Aulas sem registro")] },
  ),
  cut("P10", "Média", "Quais grupos estão mais atrasados em média?", ["grupo"], [days], {
    expressions: [{ as: "media", expr: { fn: "avg", args: [days] } }],
    sort: { column: days, direction: "desc" },
  }),
  cut(
    "DI1",
    "Only billing and attendance, by class",
    "Receita e frequência por turma",
    ["turma"],
    [revenue, attendance],
  ),
  cut(
    "BI6",
    "Payer denominator and stage instead of student and track",
    "Ticket médio por estágio e mês, com variação",
    ["estagio", "mes"],
    [ticket],
    change(ticket),
  ),
  cut(
    "CF2",
    "Overdue balance composition without provision",
    "Participação de cada tipo de cobrança no saldo vencido",
    ["tipo_cobranca"],
    [balance],
    { ...overdue, ...share(balance) },
  ),
  cut(
    "BI1",
    "Stage means estágio",
    "Quantos alunos ativos temos hoje, por trilha e estágio?",
    ["trilha", "estagio"],
    [active],
  ),
  cut("CP2", "No threshold", "Qual a frequência média por turma?", ["turma"], [attendance]),
  cut(
    "DI9",
    "Class share only",
    "Qual a participação de cada turma na receita?",
    ["turma"],
    [revenue],
    share(revenue),
  ),
  cut(
    "BI2",
    "Two completed months",
    "Alunos ativos em janeiro e fevereiro de 2020 por mês",
    ["mes"],
    [active],
    { period: { from: "2020-01", to: "2020-02" } },
  ),
  cut(
    "BI18",
    "Active population only",
    "Alunos ativos por trilha e faixa etária",
    ["trilha", "faixa_etaria"],
    [active],
  ),
  cut("CF1", "Upcoming balances without expenses", "Saldo a vencer por mês", ["mes"], [balance], {
    filters: [{ column: "situacao", operator: "eq", value: "UPCOMING" }],
  }),
  cut(
    "CF3",
    "Revenue trend without expenses",
    "Variação mensal da receita prevista",
    ["mes"],
    [revenue],
    change(revenue),
  ),
  cut(
    "CF7",
    "Billing origin without margins",
    "Receita prevista por tipo de cobrança",
    ["tipo_cobranca"],
    [revenue],
  ),
  cut(
    "CF13",
    "All due dates without a contract filter",
    "Receita prevista por mês de vencimento",
    ["mes"],
    [revenue],
  ),
  cut(
    "CF18",
    "Rank balances without Pareto threshold",
    "Dez maiores saldos vencidos por pagador",
    ["pagador"],
    [balance],
    { ...overdue, sort: { column: balance, direction: "desc" }, limit: 10 },
  ),
  cut(
    "CF19",
    "Active stock denominator, no inflation adjustment",
    "Receita por aluno ativo por mês de janeiro a fevereiro de 2020",
    ["mes"],
    [revenue, active],
    {
      period: { from: "2020-01", to: "2020-02" },
      expressions: [{ as: "por_ativo", expr: { fn: "div", args: [revenue, active] } }],
    },
  ),
  cut("OP4", "Class counts without ideal range", "Alunos ativos por turma", ["turma"], [active]),
  cut(
    "OP18",
    "Present and recorded marks by month without weekdays",
    "Presenças e marcações por mês",
    ["mes"],
    ["chamada.presencas", "chamada.marcacoes"],
  ),
  cut(
    "CD9",
    "Age groups without grades or clustering",
    "Frequência e receita por faixa etária",
    ["faixa_etaria"],
    [attendance, revenue],
  ),
  cut(
    "BI15",
    "Collectible and expected amounts without contract comparison",
    "Saldo cobrável e previsto por mês",
    ["mes"],
    [balance, revenue],
  ),
  cut(
    "BI13",
    "Distinct payers only",
    "Quantos pagadores distintos temos?",
    [],
    ["parcela.pagadores"],
  ),
  cut(
    "BI3",
    "Due date basis without cash receipts",
    "Mediana do valor previsto das parcelas por mês",
    ["mes"],
    [revenue],
    { expressions: [{ as: "mediana", expr: { fn: "median", args: [revenue] } }] },
  ),
];
