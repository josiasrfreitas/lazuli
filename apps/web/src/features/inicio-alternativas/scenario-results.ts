import type { ChatUIMessage } from "@lazuli/api";

import type { CatalogResult, ColumnType, Results, Row } from "../catalog-blocks/spec";
import type { Pin } from "../inicio/home/preferences";
import type { ScenarioKind } from "./scenario-pending";

/*
 * Laboratory scenario results (synthetic, labelled on screen) for what the real data of this
 * checkout cannot show: volume (24 months, 20 stages, a 50-row table with long names, six pinned
 * charts) and the partial case (students counted, attendance and grades not yet recorded). Shapes
 * follow the catalog items the views read (columns, types, labels), so the renderer cannot tell
 * them from a real read. Finance scenarios are synthetic too: this database lost its contracts.
 */

type Column = { name: string; label: string; type: ColumnType };

function col(name: string, label: string, type: ColumnType = "number"): Column {
  return { name, label, type };
}

export function okResult(
  item: string,
  columns: readonly Column[],
  rows: readonly Row[],
  period: Extract<CatalogResult, { status: "ok" }>["period"] = { kind: "none" },
): CatalogResult {
  return {
    status: "ok",
    item,
    columns: columns.map((column) => ({ ...column, identifiesPerson: false })),
    rows: [...rows],
    period,
    model: {
      item,
      period,
      rowCount: rows.length,
      truncated: false,
      columns: columns.map((column) => ({ ...column, nulls: 0 })),
    },
  };
}

const SEMESTER = {
  kind: "semester",
  name: "2026.2",
  start: "2026-07-01",
  end: "2026-12-19",
} as const;
const AGES = ["Até 11 anos", "12 a 17 anos", "18 anos ou mais", "Idade não informada"];

/** A deterministic wobble, so scenario numbers look measured but never change between renders. */
function wobble(index: number, spread: number): number {
  return ((index * 37) % 11) / 10 - 0.5 * spread;
}

const STAGES = [
  ...["Kids 1", "Kids 2", "Kids 3", "Kids 4"],
  ...["Teens 1", "Teens 2", "Teens 3", "Teens 4", "Teens 5", "Teens 6"],
  ...["Adults 1", "Adults 2", "Adults 3", "Adults 4", "Adults 5", "Adults 6"],
  ...["Conversation 1", "Conversation 2", "Business English", "Preparatório para exames"],
];

const TEACHERS = [
  "Maria Aparecida dos Santos Figueiredo",
  "João Pedro Albuquerque de Vasconcelos",
  "Ana Beatriz Cavalcanti Monteiro da Silva",
  "Carlos Eduardo Nogueira Bittencourt",
  "Fernanda Cristina Prado de Oliveira",
];

function indicadores(kind: ScenarioKind): CatalogResult {
  const columns = [
    col("faixa_etaria", "Faixa etária", "text"),
    col("alunos", "Alunos"),
    col("frequencia_pct", "Frequência", "percent"),
    col("nota_media", "Nota média"),
    col("saude_media", "Saúde média"),
    col("ocorrencias", "Ocorrências"),
  ];
  // Alphabetical on purpose: the order the old answer showed; the renderer puts ages in order.
  const order = ["12 a 17 anos", "18 anos ou mais", "Até 11 anos", "Idade não informada"];
  const partial = kind === "sparse";
  return okResult(
    "indicadores_pedagogicos",
    columns,
    order.map((faixa, index) => ({
      faixa_etaria: faixa,
      alunos: [62, 41, 38, 3][AGES.indexOf(faixa)] ?? 0,
      frequencia_pct: partial ? null : ([91.4, 88.7, 93.2, 85][index] ?? null),
      nota_media: partial ? null : ([8.1, 7.6, 8.4, 7.2][index] ?? null),
      saude_media: partial ? null : ([79, 74, 83, 70][index] ?? null),
      ocorrencias: partial ? 0 : ([6, 3, 2, 0][index] ?? 0),
    })),
    SEMESTER,
  );
}

function demanda(): CatalogResult {
  return okResult(
    "demanda_por_estagio",
    [
      col("estagio", "Estágio", "text"),
      col("fila_regular", "Fila regular"),
      col("entradas_ppt", "Entradas PPT"),
      col("nao_informada", "Sem formato"),
    ],
    STAGES.map((estagio, index) => ({
      estagio,
      fila_regular: Math.max(0, Math.round(14 - index * 0.55 + wobble(index, 6) * 4)),
      entradas_ppt: Math.max(0, Math.round(3 + wobble(index + 3, 2) * 3)),
      nao_informada: index % 5 === 0 ? 1 : 0,
    })),
    SEMESTER,
  );
}

function cobertura(): CatalogResult {
  return okResult(
    "cobertura_indicadores",
    [
      col("faixa_etaria", "Faixa etária", "text"),
      col("alunos", "Alunos"),
      col("com_chamada", "Com chamada"),
      col("com_notas", "Com notas"),
      col("com_indice", "Com índice"),
      col("observados", "Observados"),
    ],
    AGES.map((faixa, index) => {
      const alunos = [62, 41, 38, 3][index] ?? 0;
      return {
        faixa_etaria: faixa,
        alunos,
        com_chamada: alunos - index,
        com_notas: Math.round(alunos * 0.8),
        com_indice: Math.round(alunos * 0.7),
        observados: index,
      };
    }),
    SEMESTER,
  );
}

function retencao(): CatalogResult {
  return okResult(
    "retencao_semestral",
    [
      col("escola", "Escola", "text"),
      col("anterior", "Semestre anterior", "text"),
      col("base", "Base"),
      col("entradas", "Entradas"),
      col("transferencias", "Transferências"),
      col("saidas", "Saídas"),
      col("rescisoes", "Rescisões"),
      col("sem_confirmacao", "Sem confirmação"),
      col("vencimentos", "Vencimentos"),
      col("renovacoes", "Renovações"),
    ],
    [
      {
        escola: "Escola",
        anterior: "2026.1",
        base: 144,
        entradas: 21,
        transferencias: 4,
        saidas: 9,
        rescisoes: 3,
        sem_confirmacao: 11,
        vencimentos: 38,
        renovacoes: 27,
      },
    ],
    SEMESTER,
  );
}

function saude(): CatalogResult {
  const components = ["Frequência", "Notas", "Ocorrências", "Intervenções"];
  return okResult(
    "composicao_saude",
    [
      col("faixa_etaria", "Faixa etária", "text"),
      col("componente", "Componente", "text"),
      col("valor", "Valor"),
      col("peso", "Peso", "percent"),
    ],
    AGES.slice(0, 3).flatMap((faixa, ageIndex) =>
      components.map((componente, index) => ({
        faixa_etaria: faixa,
        componente,
        valor: 70 + ((ageIndex * 7 + index * 5) % 25),
        peso: [40, 30, 20, 10][index] ?? 0,
      })),
    ),
    SEMESTER,
  );
}

function months(count: number, last: string): string[] {
  const [year, month] = last.split("-").map(Number);
  return Array.from({ length: count }, (_slot, index) => {
    const total = (year ?? 2026) * 12 + (month ?? 12) - 1 - (count - 1 - index);
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

function receita(): CatalogResult {
  return okResult(
    "receita_mensal",
    [
      col("mes", "Mês", "date"),
      col("previsto", "Previsto", "money"),
      col("recebido", "Recebido", "money"),
      col("em_aberto", "Em aberto", "money"),
    ],
    months(12, "2026-12").map((mes, index) => {
      const previsto = 98_000 + index * 900;
      const recebido = index === 11 ? 61_000 : previsto - 3_000 - ((index * 1_700) % 5_000);
      return { mes, previsto, recebido, em_aberto: previsto - recebido };
    }),
    { kind: "months", from: "2026-01", to: "2026-12" },
  );
}

function parcelas(): CatalogResult {
  return okResult(
    "parcelas_vencidas",
    [
      col("pagador", "Pagador", "text"),
      col("beneficiarios", "Beneficiários", "text"),
      col("vencimento", "Vencimento", "date"),
      col("dias_atraso", "Dias de atraso"),
      col("saldo", "Saldo", "money"),
    ],
    TEACHERS.concat(TEACHERS).map((name, index) => ({
      pagador: `${name} (cenário)`,
      beneficiarios: `Estudante ${String(index + 1).padStart(2, "0")} (cenário)`,
      vencimento: `2026-${String(10 - (index % 4)).padStart(2, "0")}-10`,
      dias_atraso: 95 - index * 8,
      saldo: 230 * (1 + (index % 3)),
    })),
  );
}

function vencido(): Results {
  return {
    saldo: okResult(
      "saldo_vencido",
      [col("saldo", "Saldo vencido", "money"), col("pagadores", "Pagadores")],
      [{ saldo: 18_420, pagadores: 23 }],
    ),
    faixas: okResult(
      "atraso_por_faixa",
      [
        col("faixa", "Faixa", "text"),
        col("saldo", "Saldo vencido", "money"),
        col("parcelas", "Parcelas"),
      ],
      ["16-30 dias", "1-15 dias", "61-90 dias", "Mais de 90 dias", "31-60 dias"].map(
        (faixa, index) => ({
          faixa,
          saldo: [5_200, 3_100, 2_900, 4_400, 2_820][index] ?? 0,
          parcelas: [21, 14, 9, 12, 8][index] ?? 0,
        }),
      ),
    ),
  };
}

/** The results of a pinned view in a dense scenario, by the view's result ids. */
export function scenarioViewResults(view: string): Results | undefined {
  const byView: Record<string, () => Results> = {
    indicadores: () => ({ indicadores: indicadores("dense") }),
    demanda: () => ({ demanda: demanda() }),
    cobertura: () => ({ cobertura: cobertura() }),
    retencao: () => ({ retencao: retencao() }),
    saude: () => ({ saude: saude() }),
    "receita-mensal": () => ({ receita: receita() }),
    parcelas: () => ({ parcelas: parcelas() }),
    vencido,
  };
  return byView[view]?.();
}

export function scenarioPinResults(pin: Pin): Results | undefined {
  if (pin.kind === "view") return scenarioViewResults(pin.view);
  return { "1": attendanceMonths() };
}

function attendanceMonths(): CatalogResult {
  return okResult(
    "frequencia_semanal",
    [
      col("mes", "Mês", "date"),
      col("aulas", "Aulas dadas"),
      col("frequencia_pct", "Frequência", "percent"),
    ],
    months(24, "2026-12").map((mes, index) => ({
      mes,
      aulas: 180 + ((index * 23) % 40) - (index % 12 === 0 || index % 12 === 1 ? 120 : 0),
      frequencia_pct: Math.round((88 + wobble(index, 1) * 5 + (index > 12 ? 1.5 : 0)) * 10) / 10,
    })),
    { kind: "months", from: "2025-01", to: "2026-12" },
  );
}

function teacherTable(): CatalogResult {
  return okResult(
    "medias_turma",
    [
      col("turma", "Turma", "text"),
      col("docente", "Docente", "text"),
      col("alunos", "Alunos"),
      col("frequencia_pct", "Frequência", "percent"),
      col("nota_media", "Nota média"),
    ],
    Array.from({ length: 50 }, (_slot, index) => ({
      turma: `${STAGES[index % STAGES.length]?.toUpperCase().replaceAll(" ", "")}-${["SEG/QUA", "TER/QUI", "SAB"][index % 3]}-${18 + (index % 4)}:00`,
      docente: `${TEACHERS[index % TEACHERS.length]} (cenário)`,
      alunos: 4 + ((index * 7) % 11),
      frequencia_pct: Math.round((82 + ((index * 13) % 17)) * 10) / 10,
      nota_media: Math.round((6.5 + ((index * 11) % 30) / 10) * 10) / 10,
    })),
  );
}

type Part = ChatUIMessage["parts"][number];

function question(id: string, text: string): ChatUIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function answer(
  id: string,
  text: string,
  reads: { id: string; title: string; result: CatalogResult }[],
  blocks: unknown[],
): ChatUIMessage {
  const parts: Part[] = [
    { type: "text", text, state: "done" },
    ...reads.map((read): Part => ({
      type: "data-catalog",
      id: read.id,
      data: { title: read.title, result: read.result as never },
    })),
    { type: "data-blocks", data: { blocks: blocks as never } },
  ];
  return { id, role: "assistant", parts };
}

/** Three dense answers: 24 months on two axes, 20 stages, 50 classes with long teacher names. */
export function denseConversation(): ChatUIMessage[] {
  return [
    question("cenario-q1", "Como evoluíram as aulas dadas e a frequência nos últimos 24 meses?"),
    answer(
      "cenario-a1",
      "Cenário do laboratório (dados sintéticos): 24 meses de aulas dadas e frequência média.",
      [{ id: "1", title: "Frequência por mês", result: attendanceMonths() }],
      [
        {
          type: "stat",
          result: "1",
          label: "Aulas dadas no período",
          column: "aulas",
          aggregate: "sum",
        },
        {
          type: "stat",
          result: "1",
          label: "Frequência no último mês",
          column: "frequencia_pct",
          aggregate: "last",
        },
        {
          type: "chart",
          result: "1",
          title: "Aulas dadas e frequência por mês",
          x: "mes",
          series: [
            { column: "aulas", mark: "bar" },
            { column: "frequencia_pct", mark: "line", axis: "right" },
          ],
        },
      ],
    ),
    question("cenario-q2", "Quantos alunos aguardam turma em cada estágio?"),
    answer(
      "cenario-a2",
      "Cenário do laboratório (dados sintéticos): fila por estágio em 20 estágios.",
      [{ id: "1", title: "Demanda por estágio", result: demanda() }],
      [
        {
          type: "stat",
          result: "1",
          label: "Na fila regular",
          column: "fila_regular",
          aggregate: "sum",
        },
        {
          type: "stat",
          result: "1",
          label: "Entradas PPT",
          column: "entradas_ppt",
          aggregate: "sum",
        },
        {
          type: "chart",
          result: "1",
          title: "Fila e entradas PPT por estágio",
          x: "estagio",
          series: [
            { column: "fila_regular", mark: "bar" },
            { column: "entradas_ppt", mark: "bar" },
          ],
        },
      ],
    ),
    question("cenario-q3", "Quais turmas têm a frequência mais baixa, com docente e nota média?"),
    answer(
      "cenario-a3",
      "Cenário do laboratório (dados sintéticos): 50 turmas, da menor frequência para a maior.",
      [{ id: "1", title: "Médias por turma", result: teacherTable() }],
      [
        { type: "stat", result: "1", label: "Turmas", column: "turma", aggregate: "count" },
        {
          type: "stat",
          result: "1",
          label: "Menor frequência",
          column: "frequencia_pct",
          aggregate: "min",
        },
        {
          type: "table",
          result: "1",
          columns: ["turma", "docente", "alunos", "frequencia_pct", "nota_media"],
          sortBy: { column: "frequencia_pct", direction: "asc" },
        },
      ],
    ),
  ];
}

/** The partial case: students counted, attendance and grades not yet recorded this semester. */
export function sparseConversation(): ChatUIMessage[] {
  return [
    question("cenario-q4", "Como estão frequência e notas por faixa etária neste semestre?"),
    answer(
      "cenario-a4",
      "Cenário do laboratório (dados sintéticos): o semestre começou e ainda não há chamada nem notas.",
      [{ id: "1", title: "Indicadores pedagógicos", result: indicadores("sparse") }],
      [
        {
          type: "stat",
          result: "1",
          label: "Alunos no semestre",
          column: "alunos",
          aggregate: "sum",
        },
        {
          type: "stat",
          result: "1",
          label: "Frequência média",
          column: "frequencia_pct",
          aggregate: "mean",
        },
        {
          type: "chart",
          result: "1",
          x: "faixa_etaria",
          series: [
            { column: "frequencia_pct", mark: "bar", label: "Frequência" },
            { column: "nota_media", mark: "bar", label: "Nota média" },
          ],
        },
        {
          type: "table",
          result: "1",
          columns: ["faixa_etaria", "alunos", "frequencia_pct", "nota_media", "ocorrencias"],
        },
      ],
    ),
  ];
}
