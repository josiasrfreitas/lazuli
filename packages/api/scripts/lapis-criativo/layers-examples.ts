import type { Layer, LayeredChart } from "./layers-schema.js";

type Series = Extract<Layer, { split: string | null }>;
type Example = {
  id: string;
  question: string;
  /** Where each result comes from, in the order of its id. */
  results: readonly string[];
  chart: LayeredChart;
};

function series(
  mark: Series["mark"],
  { at, name, ...rest }: { at: string; name: string } & Partial<Omit<Series, "mark">>,
): Series {
  const [result = "", x = "", y = ""] = at.split(".");
  const plain = { split: null, stack: false, shift: null, focus: null, label: null };
  return { mark, result, ["x"]: x, ["y"]: y, name, ...plain, ...rest };
}
function monthly(title: string, layers: Layer[]): LayeredChart {
  return { type: "layers", title, width: "full", axis: "month", panels: [{ title: null, layers }] };
}

const RECEIVED = "lista_recebimentos por mes: SUM(valor_reais) AS recebido_reais";
const MOVING =
  "SELECT mes, recebido_reais, CASE WHEN ROW_NUMBER() OVER (ORDER BY mes) >= 3 THEN AVG(recebido_reais) OVER (ORDER BY mes ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) END AS media_movel_reais FROM r1";

export const examples: readonly Example[] = [
  {
    id: "barras-e-linha",
    question: "me traz em gráfico de linha + barras a receita dos últimos 6 meses",
    results: [RECEIVED + ", SUM(liquido_apos_estornos_reais) AS liquido_reais"],
    chart: monthly("Receita dos últimos 6 meses", [
      series("bar", { at: "r1.mes.recebido_reais", name: "Recebido" }),
      series("line", { at: "r1.mes.liquido_reais", name: "Líquido de taxas e estornos" }),
    ]),
  },
  {
    id: "media-e-melhor-mes",
    question: "põe a média em cima e destaca o melhor mês",
    results: [RECEIVED, "AVG(recebido_reais) AS media_reais FROM r1, sem o mês em curso"],
    chart: monthly("Receita por mês", [
      series("bar", { at: "r1.mes.recebido_reais", name: "Recebido", focus: "@max" }),
      { mark: "rule", result: "r2", ["y"]: "media_reais", name: "Média dos meses completos" },
    ]),
  },
  {
    id: "media-movel",
    question: "a receita está subindo ou é só um mês bom?",
    results: [RECEIVED, MOVING],
    chart: monthly("Receita e tendência", [
      series("bar", { at: "r2.mes.recebido_reais", name: "Recebido" }),
      series("line", { at: "r2.mes.media_movel_reais", name: "Média de 3 meses" }),
    ]),
  },
  {
    id: "meta",
    question: "minha meta é 50 mil por mês, em quais meses bati?",
    results: [RECEIVED],
    chart: monthly("Receita e meta", [
      series("bar", { at: "r1.mes.recebido_reais", name: "Recebido", focus: "@goal" }),
      { mark: "goal", said: "50 mil por mês", name: "Meta" },
    ]),
  },
  {
    id: "faixa",
    question: "a frequência varia muito entre as turmas?",
    results: [
      "lista_presencas por mes e turma: 100.0 * SUM(presente) / COUNT(*) AS frequencia_pct",
      "MIN(frequencia_pct) AS menor_pct, MAX(frequencia_pct) AS maior_pct FROM r1 por mes",
      "lista_presencas por mes: 100.0 * SUM(presente) / COUNT(*) AS escola_pct",
    ],
    chart: monthly("Frequência por mês", [
      {
        mark: "band",
        result: "r2",
        ["x"]: "mes",
        low: "menor_pct",
        high: "maior_pct",
        name: "Da menor à maior turma",
        shift: null,
      },
      series("line", { at: "r3.mes.escola_pct", name: "Escola" }),
    ]),
  },
  {
    id: "pontos-e-tendencia",
    question: "quem falta mais tira nota menor?",
    results: [
      "uma linha por aluno: faltas e nota_media",
      "reta de mínimos quadrados sobre r1, em sql: faltas, nota_tendencia",
    ],
    chart: {
      type: "layers",
      title: "Faltas e notas",
      width: "full",
      axis: "number",
      panels: [
        {
          title: null,
          layers: [
            series("point", { at: "r1.faltas.nota_media", name: "Alunos", label: "aluno" }),
            series("line", { at: "r2.faltas.nota_tendencia", name: "Tendência" }),
          ],
        },
      ],
    },
  },
  {
    id: "empilhado-e-total",
    question: "como as pessoas pagam, mês a mês, e quanto dá no total?",
    results: [
      "lista_recebimentos por mes e metodo: SUM(valor_reais) AS recebido_reais",
      "recebido_reais de r1 somado por mes",
    ],
    chart: monthly("Recebimentos por forma de pagamento", [
      series("bar", {
        at: "r1.mes.recebido_reais",
        name: "Recebido",
        split: "metodo",
        stack: true,
      }),
      series("line", { at: "r2.mes.recebido_reais", name: "Total", label: "recebido_reais" }),
    ]),
  },
  {
    id: "semestres",
    question: "compara a receita deste semestre com a do anterior e mostra a média",
    results: [
      RECEIVED + ", de 2026-07-01 a 2026-12-31",
      RECEIVED + ", de 2026-01-01 a 2026-06-30",
      "AVG(recebido_reais) AS media_reais FROM r1, sem o mês em curso",
    ],
    chart: monthly("Receita: este semestre e o anterior", [
      series("bar", { at: "r1.mes.recebido_reais", name: "Este semestre" }),
      series("line", { at: "r2.mes.recebido_reais", name: "Semestre anterior", shift: 6 }),
      { mark: "rule", result: "r3", ["y"]: "media_reais", name: "Média deste semestre" },
    ]),
  },
  {
    id: "turma-e-escola",
    question: "a inadimplência desta turma é pior que a da escola?",
    results: [
      "lista_parcelas vencidas até ontem, dos alunos da turma, por mes: 100.0 * SUM(saldo_vencido_reais) / SUM(liquido_reais) AS vencido_pct",
      "a mesma conta, com a escola inteira",
    ],
    chart: monthly("Parcelas de cada mês ainda em atraso hoje", [
      series("bar", { at: "r1.mes.vencido_pct", name: "Turma" }),
      series("line", { at: "r2.mes.vencido_pct", name: "Escola" }),
    ]),
  },
  {
    id: "paineis",
    question: "mostra receita e matrículas por mês juntas",
    results: [
      RECEIVED,
      "lista_matriculas sem transferências",
      "r2 por mes: COUNT(*) AS matriculas",
    ],
    chart: {
      type: "layers",
      title: "Receita e matrículas",
      width: "full",
      axis: "month",
      panels: [
        {
          title: "Receita",
          layers: [series("bar", { at: "r1.mes.recebido_reais", name: "Recebido" })],
        },
        {
          title: "Matrículas",
          layers: [series("bar", { at: "r3.mes.matriculas", name: "Entradas em turma" })],
        },
      ],
    },
  },
  {
    id: "indice",
    question: "a receita cresce no mesmo ritmo dos alunos?",
    results: [
      RECEIVED,
      "lista_presencas por mes: COUNT(DISTINCT aluno) AS alunos",
      "SELECT mes, 100.0 * recebido_reais / NULLIF(FIRST_VALUE(recebido_reais) OVER (ORDER BY mes), 0) AS receita_indice FROM r1",
      "a mesma conta sobre r2: alunos_indice",
    ],
    chart: monthly("Ritmo da receita e dos alunos, primeiro mês = 100", [
      series("line", { at: "r3.mes.receita_indice", name: "Receita" }),
      series("line", { at: "r4.mes.alunos_indice", name: "Alunos com aula" }),
    ]),
  },
];
