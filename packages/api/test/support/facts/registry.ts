type Status = "decidido" | "a decidir";
type Definition = { description: string; test: string; status: Status };
function definition(description: string, test: string): Definition {
  const status = "a decidir";
  return { description, test, status };
}
type Kind = "tempo" | "categoria" | "entidade";
function dimension(kind: Kind, description: string): Definition & { kind: Kind } {
  return { kind, ...definition(description, "dimensões conformadas") };
}
export const dimensions = {
  aluno: dimension(
    "entidade",
    "Aluno do contrato ou beneficiário ativo, ou da matrícula da chamada",
  ),
  turma: dimension("entidade", "Turma da chamada ou única matrícula na data de vencimento"),
  estagio: dimension("entidade", "Único progresso vigente na matrícula do evento"),
  pagador: dimension("entidade", "Responsável financeiro do contrato ou pedido"),
  tipo: dimension(
    "categoria",
    "Natureza da cobrança, mensalidade para contrato vigente da chamada",
  ),
  mes: dimension("tempo", "Mês civil do evento em São Paulo"),
  faixa: dimension("categoria", "Idade no início do semestre"),
  total: dimension("categoria", "Todos os eventos selecionados"),
};
type Unit = "centavos" | "razão" | "pessoas" | "aulas";
function measure([column, unit, description, test]: [string, Unit, string, string]): Definition & {
  column: string;
  unit: Unit;
} {
  return { column, unit, ...definition(description, test) };
}
export const fields = {
  "parcela.previsto": measure([
    "previsto",
    "centavos",
    "Principal com ajustes, sem dispensas",
    "receita_mensal",
  ]),
  "parcela.saldo": measure([
    "greatest(previsto-pago,0)",
    "centavos",
    "Previsto menos pago líquido, mínimo zero",
    "saldo_vencido",
  ]),
  "parcela.pago": measure([
    "pago",
    "centavos",
    "Alocações líquidas de reversão por vencimento",
    "receita_mensal",
  ]),
  "parcela.pagador": measure(["pagador", "pessoas", "Pagadores distintos", "saldo_vencido"]),
  "chamada.frequencia": measure([
    "presente::int",
    "razão",
    "Média do indicador de presença sem reposição",
    "frequencia_semanal",
  ]),
  "chamada.presencas": measure([
    "presente::int",
    "aulas",
    "Presenças confirmadas",
    "frequencia_turma",
  ]),
  "chamada.aluno": measure([
    "aluno",
    "pessoas",
    "Alunos distintos marcados",
    "dimensões conformadas",
  ]),
};
export const registry = {
  parcela: {
    metric: "parcela.previsto",
    second: "parcela.pago",
    category: "turma",
    entity: "aluno",
    time: "mes",
  },
  chamada: {
    metric: "chamada.presencas",
    second: "chamada.frequencia",
    category: "turma",
    entity: "aluno",
    time: "mes",
  },
  caixa: { metric: "caixa.liquido", category: "meio", entity: "pagador", time: "mes" },
  despesa: { metric: "despesa.valor", category: "motivo", time: "mes" },
  matricula: {
    metric: "matricula.entradas",
    category: "turma",
    entity: "aluno",
    time: "mes",
    end: "saida",
  },
  lead: {
    metric: "lead.entradas",
    category: "origem",
    entity: "oportunidade",
    time: "mes",
    end: "matricula",
    steps: "abertura,experimental realizada,matrícula",
  },
} as const;
type Feature = "metric" | "category" | "entity" | "time" | "second" | "end" | "steps";
type Method = "sum" | "median" | "pct_change" | "share";
function analysis([description, requires, operators, fn]: [
  string,
  Feature[],
  string[],
  Method?,
]): Definition & { requires: Feature[]; operators: string[]; fn: Method | undefined } {
  return { ...definition(description, "matriz de análises"), requires, operators, fn };
}
export const analyses = {
  comparar: analysis(["Compare os grupos", ["category"], ["sum", "div", "sub"], "sum"]),
  tendencia: analysis([
    "Qual a variação mensal",
    ["time"],
    ["pct_change", "moving_avg"],
    "pct_change",
  ]),
  composicao: analysis(["Qual a participação de cada grupo", ["category"], ["share"], "share"]),
  distribuicao: analysis([
    "Qual a mediana",
    ["metric"],
    ["median", "percentile", "stddev", "bin"],
    "median",
  ]),
  ranking: analysis(["Ordene os grupos", ["category"], ["rank"]]),
  relacao: analysis(["Qual a correlação entre medidas", ["second"], ["corr"]]),
  coorte: analysis(["Compare pelo mês inicial", ["time", "entity"], ["first"]]),
  funil: analysis(["Quantos avançaram em ordem", ["steps", "entity", "time"], ["funnel"]]),
  duracao: analysis([
    "Quanto tempo até a saída ou conversão",
    ["time", "end", "entity"],
    ["days", "survival"],
  ]),
  anomalia: analysis(["Quais meses destoam do histórico", ["time"], ["zscore"]]),
  projecao: analysis(["Qual a projeção pela média móvel", ["time"], ["moving_avg", "project"]]),
};
export function matrix(): {
  fact: string;
  type: string;
  question: string;
  request: object | null;
  plan: object;
}[] {
  return Object.entries(registry).flatMap(([fact, spec]) =>
    Object.entries(analyses)
      .filter(([, analysisType]) => analysisType.requires.every((feature) => feature in spec))
      .map(([type, analysisType]) => {
        const group = analysisType.requires.includes("time") ? spec.time : spec.category;
        const dimension = type === "distribuicao" ? "total" : group;
        const sum = { fn: "sum", field: spec.metric };
        const base = analysisType.fn === "median" ? { fn: "median", field: spec.metric } : sum;
        const expression =
          analysisType.fn === "share" || analysisType.fn === "pct_change"
            ? { fn: analysisType.fn, arg: sum }
            : base;
        return {
          fact,
          type,
          question: `${analysisType.description} de ${spec.metric}?`,
          request:
            analysisType.fn && (fact === "parcela" || fact === "chamada")
              ? { dimension, expressions: [expression] }
              : null,
          plan: { ...spec, operators: analysisType.operators },
        };
      }),
  );
}

export const terms = {
  "Aluno ativo": {
    description: "Matrícula vigente na data, sem correção nem suspensão vigente",
    status: "a decidir pelo dono",
  },
  "Evasão / churn": {
    description:
      "Saída por abandono ou ausência no período seguinte após 60 dias, sem transferências",
    status: "a decidir pelo dono",
  },
  "Retenção / rematrícula / continuidade": {
    description:
      "Ativos no fim com nova matrícula até 60 dias após início seguinte / ativos no fim",
    status: "a decidir pelo dono",
  },
  Receita: {
    description: "Previsto por vencimento com ajustes sem dispensas, caixa em série separada",
    status: "a decidir pelo dono",
  },
  Inadimplência: {
    description:
      "Saldo positivo após vencimento de parcela ativa não dispensada / previsto do recorte",
    status: "a decidir pelo dono",
  },
  "Ticket médio / receita por aluno": {
    description: "Previsto dividido por pagadores distintos, distinguir aluno e separar material",
    status: "a decidir pelo dono",
  },
  "Ocupação / utilização de turma": {
    description: "Matrículas vigentes / capacidade na data de corte",
    status: "a decidir pelo dono",
  },
  "Lead / interessado / lead qualificado / conversão": {
    description:
      "Oportunidade por candidato, qualificada após contato, convertida na matrícula vinculada",
    status: "a decidir pelo dono",
  },
  "Novo aluno vs. rematrícula vs. reativação": {
    description:
      "Primeira entrada histórica, continuidade no período seguinte ou retorno após intervalo",
    status: "a decidir pelo dono",
  },
  "Aprovado / reprovado / saiu": {
    description: "Resultado registrado da etapa, saída separada, sem nota é pendência",
    status: "a decidir pelo dono",
  },
  "Frequência / presença": {
    description: "Presenças / marcações confirmadas válidas, sem compensação",
    status: "a decidir pelo dono",
  },
  "Health score / risco": {
    description:
      "Usar componentes e pesos versionados do indicador da escola, preservar avaliação manual separada",
    status: "a decidir pelo dono",
  },
  "Margem / custo por aluno": {
    description: "Previsto menos despesa por competência rateada por aluno-dia",
    status: "a decidir pelo dono",
  },
  "Período letivo e mês de competência": {
    description: "Semestre cadastrado inclusivo, mês civil de vencimento mesmo em férias",
    status: "a decidir pelo dono",
  },
  "Pagador vs. responsável vs. aluno": {
    description: "Cobrança por pagador, comunicação por responsável, ensino por aluno",
    status: "a decidir pelo dono",
  },
  "Origem do lead": {
    description: "LeadSource declarado na oportunidade, OTHER separado sem texto",
    status: "a decidir pelo dono",
  },
  "Horário de negócio": {
    description: "Datas civis em America/Sao_Paulo, corte diário à meia-noite",
    status: "a decidir pelo dono",
  },
} as const;
