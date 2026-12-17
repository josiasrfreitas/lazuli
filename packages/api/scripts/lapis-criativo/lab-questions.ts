/*
 * What the paid runs ask, in conversations, so that "put the mean over it" has an "it". `truth` is
 * how the right numbers are read and calculated, outside the model; a run says how many of them
 * reached the screen. Without one, the answer is read by a person.
 */
export type Call = readonly [tool: "consultar" | "calcular", input: Record<string, unknown>];
/**
 * One way of reading the question, and its numbers: the values of these columns in the last call.
 * A question may be read in more than one right way. `accepted: false` names a reading that answers
 * something else, which is told apart from a wrong number.
 */
export type Reading = {
  name: string;
  accepted: boolean;
  calls: readonly Call[];
  columns: string[];
  /** The answer may be the names of these months, written in the text. */
  months?: true;
};
export type Turn = { question: string; truth?: readonly Reading[] };
export type Talk = { id: string; turns: readonly Turn[] };

const read = (nome: string, filtros: object = {}): Call => ["consultar", { nome, filtros }];
const sql = (ids: string[], text: string): Call => ["calcular", { ids, motor: "sql", sql: text }];

const right = (calls: readonly Call[], columns: string[]): Reading[] => [
  { name: "esperada", accepted: true, calls, columns },
];

const SIX_MONTHS = { de: "2026-07-01", ate: "2026-12-31" };
const BEFORE = { de: "2026-01-01", ate: "2026-06-30" };
const RECEIVED = [
  read("lista_recebimentos", SIX_MONTHS),
  sql(["r1"], "SELECT mes, SUM(valor_reais) AS recebido_reais FROM r1 GROUP BY mes ORDER BY mes"),
];
const MEAN = sql(["r2"], "SELECT AVG(recebido_reais) AS media_reais FROM r2 WHERE mes < '2026-12'");
const BEST = sql(["r2"], "SELECT MAX(recebido_reais) AS melhor_reais FROM r2");
const BOTH_SEMESTERS = [
  read("lista_recebimentos", BEFORE),
  sql(
    ["r2", "r3"],
    "SELECT mes, recebido_reais FROM r2 UNION ALL SELECT mes, SUM(valor_reais) AS recebido_reais FROM r3 GROUP BY mes",
  ),
];
const GOAL_MONTHS = sql(["r2"], "SELECT mes, recebido_reais FROM r2 WHERE recebido_reais >= 50000");

const owedBy = (who: "pagador" | "aluno"): Call[] => [
  read("lista_parcelas", { em_aberto: true }),
  sql(
    ["r1"],
    `SELECT ${who}, SUM(saldo_reais) AS saldo_reais FROM r1 GROUP BY ${who} ORDER BY saldo_reais DESC LIMIT 5`,
  ),
];

/** Parcels by something of the student: each parcel has one student, so nothing is repeated. */
function parcels(
  by: string,
  { value, where }: { value: string; where: string },
): Pick<Reading, "calls" | "columns"> {
  return {
    calls: [
      read("lista_alunos"),
      read("lista_parcelas"),
      sql(
        ["r1", "r2"],
        `SELECT a.${by}, SUM(p.${value}) AS total_reais FROM r2 p JOIN r1 a ON a.aluno = p.aluno WHERE a.${by} IS NOT NULL AND ${where} GROUP BY a.${by} HAVING SUM(p.${value}) > 0`,
      ),
    ],
    columns: ["total_reais"],
  };
}
type Period = { when: string; from: string; to: string; accepted: boolean };
/** The fixture's calendar has the semester from late August to February, as the school's own. */
const SEMESTERS: readonly Period[] = [
  { when: "de julho a dezembro", from: "2026-07-01", to: "2026-12-31", accepted: true },
  { when: "no semestre do calendário", from: "2026-08-26", to: "2027-02-10", accepted: true },
  // No list says this date: the model supposes it.
  { when: "desde 1º de agosto", from: "2026-08-01", to: "2026-12-31", accepted: false },
];
const EVER: Period = { when: "desde o começo", from: "0000", to: "9999", accepted: true };
const KINDS = { mensalidades: "p.tipo = 'TUITION'", "todas as parcelas": "1 = 1" };
const MOMENTS = { vencimento: "p.data", quitação: "p.quitacao" };

/** What came in, by the date it came in: the parcel only says whose it is. */
function receipts(by: string, where: string): Pick<Reading, "calls" | "columns"> {
  return {
    calls: [
      read("lista_alunos"),
      read("lista_parcelas"),
      read("lista_pagamentos"),
      sql(
        ["r1", "r2", "r3"],
        `SELECT a.${by}, SUM(p.valor_reais) AS total_reais FROM r3 p JOIN r2 q ON q.parcela = p.parcela JOIN r1 a ON a.aluno = q.aluno WHERE a.${by} IS NOT NULL AND ${where} GROUP BY a.${by} HAVING SUM(p.valor_reais) > 0`,
      ),
    ],
    columns: ["total_reais"],
  };
}
/** "Receita" may count by due date, by the date settled or by receipt, with or without material. */
function revenue(by: string, inSemester: boolean): Reading[] {
  const periods = inSemester ? SEMESTERS : [...SEMESTERS, EVER];
  return periods.flatMap(({ when, from, to, accepted }) =>
    Object.entries(KINDS).flatMap(([kind, only]) => {
      const during = (date: string): string => `${date} BETWEEN '${from}' AND '${to}' AND ${only}`;
      const named = (moment: string): Pick<Reading, "name" | "accepted"> => ({
        name: `${kind} por ${moment} ${when}`,
        accepted,
      });
      return [
        ...Object.entries(MOMENTS).map(([moment, date]) => ({
          ...named(moment),
          ...parcels(by, { value: "pago_reais", where: during(date) }),
        })),
        { ...named("recebimento"), ...receipts(by, during("p.data")) },
      ];
    }),
  );
}
/** What was charged for material, which is neither the revenue nor what came in. */
const MATERIAL_ORDERS: Reading = {
  name: "pedidos de material, pelo valor cobrado",
  accepted: false,
  calls: [
    read("lista_materiais", SIX_MONTHS),
    sql(["r1"], "SELECT estagio, SUM(valor_reais) AS total_reais FROM r1 GROUP BY estagio"),
  ],
  columns: ["total_reais"],
};
/** A student may have more than one enrollment: they count once in each class. */
const ENROLLED = (value: string): Call[] => [
  read("lista_matriculas"),
  read("lista_contratos"),
  sql(
    ["r1", "r2"],
    `SELECT m.turma, ${value}(c.mensalidade_reais) AS mensalidade_reais FROM (SELECT DISTINCT turma, aluno FROM r1 WHERE saida IS NULL AND ocupa_vaga = 1) m JOIN r2 c ON c.aluno = m.aluno WHERE c.vigencia = 'ACTIVE' GROUP BY m.turma`,
  ),
];

/** Questions that only a join answers, where a wrong one repeats rows. */
const joins: readonly Talk[] = [
  {
    id: "receita-por-turma",
    turns: [
      { question: "qual é a receita por turma neste semestre?", truth: revenue("turma", true) },
    ],
  },
  {
    id: "receita-por-estagio",
    turns: [
      {
        question: "qual é a receita por estágio neste semestre?",
        truth: [...revenue("estagio_turma", true), ...revenue("estagio", true), MATERIAL_ORDERS],
      },
    ],
  },
  {
    id: "aberto-por-professor",
    turns: [
      {
        question: "qual é o saldo em aberto por professor?",
        truth: [
          {
            name: "tudo em aberto",
            accepted: true,
            ...parcels("professor", { value: "saldo_reais", where: "p.em_aberto = 1" }),
          },
          {
            name: "só mensalidades",
            accepted: true,
            ...parcels("professor", {
              value: "saldo_reais",
              where: "p.em_aberto = 1 AND p.tipo = 'TUITION'",
            }),
          },
          {
            name: "só vencido",
            accepted: false,
            ...parcels("professor", { value: "saldo_vencido_reais", where: "p.em_aberto = 1" }),
          },
        ],
      },
    ],
  },
  {
    id: "matriculas-por-turma",
    turns: [
      {
        question: "a partir das matrículas, me mostra alunos e mensalidade por turma",
        truth: [
          {
            name: "soma das mensalidades",
            accepted: true,
            calls: ENROLLED("SUM"),
            columns: ["mensalidade_reais"],
          },
          {
            name: "média das mensalidades",
            accepted: true,
            calls: ENROLLED("AVG"),
            columns: ["mensalidade_reais"],
          },
        ],
      },
    ],
  },
];

export const talks: readonly Talk[] = [
  {
    id: "receita-em-conversa",
    turns: [
      {
        question: "me traz em gráfico de linha + barras a receita dos últimos 6 meses",
        truth: right(RECEIVED, ["recebido_reais"]),
      },
      {
        question: "põe a média em cima",
        truth: right([...RECEIVED, MEAN], ["media_reais"]),
      },
      {
        question: "destaca o melhor mês",
        truth: right([...RECEIVED, BEST], ["melhor_reais"]),
      },
    ],
  },
  {
    id: "semestres",
    turns: [
      {
        question: "compara a receita deste semestre com a do anterior, mês a mês, e mostra a média",
        truth: right([...RECEIVED, ...BOTH_SEMESTERS], ["recebido_reais"]),
      },
    ],
  },
  {
    id: "receita-e-matriculas",
    turns: [
      {
        question: "mostra receita e matrículas por mês juntas, neste semestre",
        truth: right(RECEIVED, ["recebido_reais"]),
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
        truth: [
          {
            name: "meses da meta",
            accepted: true,
            months: true,
            calls: [...RECEIVED, GOAL_MONTHS],
            columns: ["recebido_reais"],
          },
        ],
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
        truth: revenue("professor", false),
      },
      { question: "me mostra isso de um jeito mais revelador" },
    ],
  },
  ...joins,
  {
    id: "sem-grafico",
    turns: [
      {
        question: "quantos alunos ativos temos?",
        truth: right(
          [
            read("lista_alunos"),
            sql(["r1"], "SELECT COUNT(*) AS ativos FROM r1 WHERE matriculado_agora = 1"),
          ],
          ["ativos"],
        ),
      },
      {
        question: "quais são os 5 que mais devem e quanto cada um?",
        truth: [
          ...right(owedBy("pagador"), ["saldo_reais"]),
          { name: "por aluno", accepted: false, calls: owedBy("aluno"), columns: ["saldo_reais"] },
        ],
      },
    ],
  },
];
