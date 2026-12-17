/*
 * Twelve questions and the calls that answer them, taken from the bench's recordings where one
 * exists (`motor/`). `{aluno}` is filled in with an invented person of the fixture.
 */
type Call = readonly [tool: "consultar" | "calcular", input: Record<string, unknown>];
export type Question = { id: string; question: string; calls: readonly Call[] };

const read = (nome: string, filtros?: object): Call => [
  "consultar",
  { nome, ...(filtros ? { filtros } : {}) },
];
const steps = (ids: string[], ...list: object[]): Call => [
  "calcular",
  { ids, motor: "steps", steps: JSON.stringify(list) },
];
const sql = (ids: string[], text: string): Call => ["calcular", { ids, motor: "sql", sql: text }];

const ACTIVE = { op: "filter", column: "matriculado_agora", test: "eq", value: true };
const SEMESTER = { de: "2026-07-01", ate: "2026-12-31" };
const OPEN = { em_aberto: true };

export const questions: readonly Question[] = [
  {
    id: "panorama",
    question: "Como a escola está hoje?",
    calls: [
      read("lista_alunos"),
      read("lista_turmas"),
      read("lista_parcelas", OPEN),
      sql(
        ["r1", "r2", "r3"],
        "SELECT (SELECT COUNT(*) FROM r1 WHERE matriculado_agora) AS alunos_ativos, (SELECT COUNT(*) FROM r2) AS turmas, (SELECT SUM(vagas) FROM r2) AS vagas, (SELECT SUM(saldo_vencido_reais) FROM r3) AS vencido_reais, (SELECT SUM(saldo_a_vencer_reais) FROM r3) AS a_vencer_reais",
      ),
      steps(
        ["r1"],
        ACTIVE,
        { op: "group", by: ["estagio"], metrics: { alunos: "count" } },
        {
          op: "sort",
          column: "alunos",
          direction: "desc",
        },
      ),
      read("lista_visitas", { de: "2026-12-18", ate: "2026-12-18" }),
    ],
  },
  {
    id: "duas-turmas",
    question: "Compara as duas turmas com mais alunos.",
    calls: [
      read("lista_turmas"),
      steps(["r1"], { op: "sort", column: "alunos", direction: "desc", limit: 2 }),
    ],
  },
  {
    id: "historico",
    question: "O que aconteceu com {aluno} neste semestre?",
    calls: [
      read("lista_presencas", { ...SEMESTER, aluno: "{aluno}" }),
      read("lista_notas", { ...SEMESTER, aluno: "{aluno}" }),
      read("lista_ocorrencias", { ...SEMESTER, aluno: "{aluno}" }),
      steps(
        ["r1"],
        { op: "group", by: ["mes", "presente"], metrics: { aulas: "count" } },
        {
          op: "sort",
          column: "mes",
          direction: "asc",
        },
      ),
    ],
  },
  {
    id: "ranking",
    question: "Quais são os 5 que mais devem e quanto cada um?",
    calls: [
      read("lista_parcelas", { em_aberto: true, vencida_em_aberto: true }),
      steps(
        ["r1"],
        {
          op: "group",
          by: ["pagador"],
          metrics: { vencido_reais: "sum:saldo_vencido_reais", parcelas: "count" },
        },
        { op: "sort", column: "vencido_reais", direction: "desc", limit: 5 },
      ),
    ],
  },
  {
    id: "evolucao",
    question: "Como evoluíram as faltas mês a mês neste semestre?",
    calls: [
      read("lista_presencas", { de: "2026-07-01", ate: "2026-08-31", presente: false }),
      read("lista_presencas", { de: "2026-09-01", ate: "2026-10-31", presente: false }),
      read("lista_presencas", { de: "2026-11-01", ate: "2026-12-17", presente: false }),
      sql(
        ["r1", "r2", "r3"],
        "SELECT mes, COUNT(*) AS faltas FROM (SELECT mes FROM r1 UNION ALL SELECT mes FROM r2 UNION ALL SELECT mes FROM r3) GROUP BY mes ORDER BY mes",
      ),
    ],
  },
  {
    id: "concentracao",
    question: "Em que faixa etária e estágio os alunos se concentram?",
    calls: [
      read("lista_alunos"),
      steps(
        ["r1"],
        ACTIVE,
        {
          op: "group",
          by: ["faixa_etaria", "estagio"],
          metrics: { alunos: "count" },
        },
        { op: "sort", column: "alunos", direction: "desc" },
      ),
      steps(
        ["r1"],
        ACTIVE,
        { op: "group", by: ["faixa_etaria"], metrics: { alunos: "count" } },
        {
          op: "sort",
          column: "alunos",
          direction: "desc",
        },
      ),
    ],
  },
  {
    id: "prioridades",
    question: "Monta uma lista de prioridades pra amanhã cruzando pendências e visitas.",
    calls: [
      read("lista_pendencias"),
      read("lista_visitas", { de: "2026-12-18", ate: "2026-12-18" }),
      steps(
        ["r1"],
        { op: "group", by: ["tipo"], metrics: { itens: "count" } },
        {
          op: "sort",
          column: "itens",
          direction: "desc",
        },
      ),
    ],
  },
  {
    id: "dinheiro",
    question: "Como está o dinheiro deste mês?",
    calls: [
      read("lista_recebimentos", { de: "2026-12-01", ate: "2026-12-31" }),
      read("lista_recebimentos", { de: "2026-11-01", ate: "2026-11-30" }),
      sql(
        ["r1", "r2"],
        "SELECT d.recebido AS recebido_reais, n.recebido AS novembro_reais, d.recebido - n.recebido AS diferenca_reais, d.pagamentos AS pagamentos FROM (SELECT SUM(valor_reais) AS recebido, COUNT(*) AS pagamentos FROM r1) d, (SELECT SUM(valor_reais) AS recebido FROM r2 WHERE data <= '2026-11-17') n",
      ),
      steps(
        ["r1"],
        {
          op: "group",
          by: ["metodo"],
          metrics: { recebido_reais: "sum:valor_reais", pagamentos: "count" },
        },
        { op: "sort", column: "recebido_reais", direction: "desc" },
      ),
    ],
  },
  {
    id: "uma-linha",
    question: "Quantos alunos ativos temos?",
    calls: [
      read("lista_alunos"),
      steps(["r1"], ACTIVE, { op: "group", by: [], metrics: { alunos_ativos: "count" } }),
    ],
  },
  {
    id: "surpresa",
    question: "Me surpreende: mostra a escola de um jeito que eu nunca vi.",
    calls: [
      read("lista_turmas"),
      read("lista_alunos"),
      steps(["r1"], {
        op: "group",
        by: ["dia_semana", "turno"],
        metrics: { turmas: "count", alunos: "sum:alunos", vagas: "sum:vagas" },
      }),
      steps(
        ["r2"],
        ACTIVE,
        { op: "group", by: ["trilha"], metrics: { alunos: "count" } },
        {
          op: "sort",
          column: "alunos",
          direction: "desc",
        },
      ),
    ],
  },
  {
    id: "rematricula",
    question: "Quem ainda não respondeu a rematrícula?",
    calls: [read("lista_rematriculas")],
  },
  {
    id: "parcelas",
    question: "Mostra as parcelas em aberto por mês e situação.",
    calls: [
      read("lista_parcelas", OPEN),
      steps(
        ["r1"],
        {
          op: "group",
          by: ["mes", "situacao"],
          metrics: { parcelas: "count", saldo_reais: "sum:saldo_reais" },
        },
        { op: "sort", column: "mes", direction: "asc" },
      ),
    ],
  },
];

/** The questions whose rows are cut to see whether the answer grows with them. */
export const manyRows: ReadonlySet<string> = new Set(["rematricula", "parcelas"]);
