import type { RawBuilder } from "kysely";
export const proposed = "padrão proposto, a revisar pelo dono";
export const terms = {
  "Aluno ativo": {
    description:
      "Aluno distinto com matrícula e semestre vigentes no corte, sem pausa ou saída agendada já efetiva",
    status: proposed,
  },
  "Evasão / churn": {
    description:
      "Saída por abandono ou ausência no período seguinte após 60 dias, sem transferências",
    status: proposed,
  },
  "Retenção / rematrícula / continuidade": {
    description:
      "Ativos no fim com nova matrícula até 60 dias após início seguinte / ativos no fim",
    status: proposed,
  },
  Receita: {
    description:
      "Previsto em reais por vencimento, com ajustes e sem dispensas. Caixa em série separada",
    status: proposed,
  },
  Inadimplência: {
    description:
      "Saldo positivo após vencimento de parcela ativa não dispensada / previsto do recorte",
    status: proposed,
  },
  "Ticket médio / receita por aluno": {
    description: "Previsto mensal dividido por pagadores distintos no recorte",
    status: proposed,
  },
  "Ocupação / utilização de turma": {
    description: "Matrículas vigentes / capacidade na data de corte",
    status: proposed,
  },
  "Lead / interessado / lead qualificado / conversão": {
    description:
      "Oportunidade por candidato, qualificada após contato, convertida na matrícula vinculada",
    status: proposed,
  },
  "Novo aluno vs. rematrícula vs. reativação": {
    description:
      "Primeira entrada histórica, continuidade no período seguinte ou retorno após intervalo",
    status: proposed,
  },
  "Aprovado / reprovado / saiu": {
    description: "Resultado registrado da etapa, saída separada, sem nota é pendência",
    status: proposed,
  },
  "Frequência / presença": {
    description: "Presenças / marcações confirmadas válidas, sem compensação",
    status: proposed,
  },
  "Health score / risco": {
    description:
      "Usar componentes e pesos versionados do indicador da escola, preservar avaliação manual separada",
    status: proposed,
  },
  "Margem / custo por aluno": {
    description: "Previsto menos despesa por competência rateada por aluno-dia",
    status: proposed,
  },
  "Período letivo e mês de competência": {
    description: "Semestre cadastrado inclusivo, mês civil de vencimento mesmo em férias",
    status: proposed,
  },
  "Pagador vs. responsável vs. aluno": {
    description: "Cobrança por pagador, comunicação por responsável, ensino por aluno",
    status: proposed,
  },
  "Origem do lead": {
    description: "LeadSource declarado na oportunidade, OTHER separado sem texto",
    status: proposed,
  },
  "Horário de negócio": {
    description: "Datas civis em America/Sao_Paulo, corte diário à meia-noite",
    status: proposed,
  },
} as const;

type Definition = { label: string; description: string; status: typeof proposed };
type Kind = "time" | "category" | "entity";
export type Unit = "money" | "people" | "lessons" | "ratio" | "count";
export type Aggregation = "sum" | "count" | "count_distinct" | "avg" | "ratio";
type Dimension = Definition & { name: string; kind: Kind; localOnly: boolean };
type Measure = Definition & {
  name: string;
  unit: Unit;
  aggregation: Aggregation;
  expression: RawBuilder<number>;
};

export function dimension<const Name extends string>(
  name: Name,
  [label, kind, description]: [string, Kind, string],
): Dimension & { name: Name } {
  return { name, label, kind, description, status: proposed, localOnly: kind === "entity" };
}
export function measure<const Name extends string>(
  name: Name,
  [label, unit, aggregation, description, expression]: [
    string,
    Unit,
    Aggregation,
    string,
    RawBuilder<number>,
  ],
): Measure & { name: Name } {
  return { name, label, unit, aggregation, description, expression, status: proposed };
}
