/*
 * What the paid runs ask, in conversations, so that "put the mean over it" has an "it". `truth` is
 * how the right numbers are read and calculated, outside the model; a run says how many of them
 * reached the screen. Without one, the answer is read by a person.
 */
export type Call = readonly [tool: "consultar" | "calcular", input: Record<string, unknown>];
export type Turn = { question: string; truth?: { calls: readonly Call[]; columns: string[] } };
export type Talk = { id: string; turns: readonly Turn[] };

const read = (nome: string, filtros: object = {}): Call => ["consultar", { nome, filtros }];
const sql = (ids: string[], text: string): Call => ["calcular", { ids, motor: "sql", sql: text }];

const SIX_MONTHS = { de: "2026-07-01", ate: "2026-12-31" };
const BEFORE = { de: "2026-01-01", ate: "2026-06-30" };
const byMonth = (id: string): Call =>
  sql([id], `SELECT mes, SUM(valor_reais) AS recebido_reais FROM ${id} GROUP BY mes ORDER BY mes`);
const RECEIVED = [read("lista_recebimentos", SIX_MONTHS), byMonth("r1")];
const MEAN = sql(["r2"], "SELECT AVG(recebido_reais) AS media_reais FROM r2 WHERE mes < '2026-12'");

export const talks: readonly Talk[] = [
  {
    id: "receita-em-conversa",
    turns: [
      {
        question: "me traz em gráfico de linha + barras a receita dos últimos 6 meses",
        truth: { calls: RECEIVED, columns: ["recebido_reais"] },
      },
      {
        question: "põe a média em cima",
        truth: { calls: [...RECEIVED, MEAN], columns: ["media_reais"] },
      },
      {
        question: "destaca o melhor mês",
        truth: {
          calls: [...RECEIVED, sql(["r2"], "SELECT MAX(recebido_reais) AS melhor_reais FROM r2")],
          columns: ["melhor_reais"],
        },
      },
    ],
  },
  {
    id: "semestres",
    turns: [
      {
        question: "compara a receita deste semestre com a do anterior, mês a mês, e mostra a média",
        truth: {
          calls: [
            ...RECEIVED,
            read("lista_recebimentos", BEFORE),
            sql(
              ["r2", "r3"],
              "SELECT mes, recebido_reais FROM r2 UNION ALL SELECT mes, SUM(valor_reais) AS recebido_reais FROM r3 GROUP BY mes",
            ),
          ],
          columns: ["recebido_reais"],
        },
      },
    ],
  },
  {
    id: "receita-e-matriculas",
    turns: [
      {
        question: "mostra receita e matrículas por mês juntas, neste semestre",
        truth: { calls: RECEIVED, columns: ["recebido_reais"] },
      },
    ],
  },
  {
    id: "ritmo",
    turns: [{ question: "a receita cresce no mesmo ritmo dos alunos neste semestre?" }],
  },
  {
    id: "meta",
    turns: [
      {
        question: "minha meta é 50 mil por mês, em quais meses deste semestre bati?",
        truth: { calls: RECEIVED, columns: ["recebido_reais"] },
      },
    ],
  },
  {
    id: "turma-e-escola",
    turns: [{ question: "a inadimplência da turma com mais alunos é pior que a da escola?" }],
  },
  {
    id: "professores",
    turns: [
      {
        question:
          "me traz um gráfico mostrando a receita por professor, ligando professor, turma, alunos e contratos",
      },
      { question: "me mostra isso de um jeito mais revelador" },
    ],
  },
  {
    id: "sem-grafico",
    turns: [
      {
        question: "quantos alunos ativos temos?",
        truth: {
          calls: [
            read("lista_alunos"),
            sql(["r1"], "SELECT COUNT(*) AS ativos FROM r1 WHERE matriculado_agora = 1"),
          ],
          columns: ["ativos"],
        },
      },
      {
        question: "quais são os 5 que mais devem e quanto cada um?",
        truth: {
          calls: [
            read("lista_parcelas", { em_aberto: true }),
            sql(
              ["r1"],
              "SELECT pagador, SUM(saldo_reais) AS saldo_reais FROM r1 GROUP BY pagador ORDER BY saldo_reais DESC LIMIT 5",
            ),
          ],
          columns: ["saldo_reais"],
        },
      },
    ],
  },
];
