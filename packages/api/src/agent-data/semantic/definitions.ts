import type { MeasureUnit } from "../../catalog/definition.js";
import type { RawBuilder } from "kysely";
export const proposed = "padrão proposto, a revisar pelo dono";
export const campaignWindow = { beforeEnd: 60, afterStart: 30 } as const;
const decided = "decidido pelo dono em 14/12/2026";
export const terms = {
  Rematrícula: {
    description:
      "Cada aluno ativo no fim do semestre de origem, com ou sem proposta ou contrato. Campanha pelo início do semestre seguinte. Confirmou por publicação ou entrada válida até o corte, mesmo sem proposta. Publicação sem contrato só confirma quando houver contrato que cubra a data de entrada, mesmo após trocar de turma. Sem confirmação, recusa ou saída por desistência registrada ou agendada indica Não continua. Demais casos ficam Pendentes. Turma e estágio no fim da origem. Taxa por share de Confirmou.",
    status: decided,
  },
  "Contrato vence na virada": {
    description: `Contrato não excluído, mesmo renovado, com vencimento de ${campaignWindow.beforeEnd} dias antes do fim da origem até ${campaignWindow.afterStart} dias após o início do alvo, inclusive, em São Paulo. A retenção pedagógica conta vencimentos do semestre até o corte. A fila financeira procura contratos ainda sem renovação de hoje até 60 dias à frente.`,
    status: proposed,
  },
  "Próximo material": {
    description:
      "Aluno ativo por livro previsto na fila de coordenação hoje, com turma e semestre de origem e estágio do próximo livro. Venda válida cobre o estágio mesmo sem pagamento. Sem dispensa registrada. Questão para o dono: após reprovação ao fim do plano, a fila indica repetição, mas material-needs.ts do financeiro pode pedir o próximo livro. Receita em parcela por vencimento e estágio vigente.",
    status: proposed,
  },
  "Aluno ativo": {
    description:
      "Aluno distinto na escola ou em cada turma, com semestre e matrícula vigentes, entrada inclusiva e saída exclusiva. Excluir CORRECTION e pausa ou saída agendada efetiva. Sem período, usar hoje mesmo por mês. Com período, usar o fim de cada intervalo até hoje. Comparar classTickets na mesma data, pois pode ancorar no semestre próximo nas férias, manter correções e exibir turmas vazias.",
    status: proposed,
  },
  "Evasão / churn": {
    description:
      "Abandono ou ausência de retorno até 60 dias após o início do período seguinte, sem contar transferências. schoolRetention mede abandono da coorte inicial até o corte e conta quem entrou em turma entre as propostas do ano anterior, mesmo sem contrato, e não é rematrícula.",
    status: proposed,
  },
  "Retenção / continuidade": {
    description:
      "Ativos no fim que retornam à escola até 60 dias após o início seguinte / ativos no fim. A retenção pedagógica pode incluir conclusões e transferências do último dia. Continuidade escolar independe de renovação contratual.",
    status: proposed,
  },
  Receita: {
    description:
      "Previsto em reais por vencimento, inclusive nas férias, com ajustes e sem dispensas. Inclui recebimentos e saldo com descontos aplicáveis, sem encargos em aberto. Exclui pedidos cancelados ou excluídos e pagadores excluídos. Caixa segue a data do movimento.",
    status: proposed,
  },
  Inadimplência: {
    description:
      "Saldo vencido atual / previsto total do recorte. O complemento da taxa de cobrança da tela usa apenas vencimentos maturados.",
    status: proposed,
  },
  "Ticket médio por pagador": {
    description:
      "Ticket médio mensal ponderado por pagadores: previsto total dividido pela soma das contagens mensais de pagadores distintos. Receita por aluno usa alunos distintos. classTickets divide mensalidades contratuais atribuídas pelos ativos da turma.",
    status: proposed,
  },
  "Ocupação / utilização de turma": {
    description:
      "Alunos ativos distintos da turma / capacidade na mesma data de corte de matrícula.",
    status: proposed,
  },
  "Lead / interessado / lead qualificado / conversão": {
    description:
      "Oportunidade de entrada ou nova colocação, inclusive para aluno existente. Propõe-se qualificar após contato e converter pela matrícula vinculada.",
    status: proposed,
  },
  "Novo aluno vs. rematrícula vs. reativação": {
    description:
      "Primeira entrada histórica na escola, continuidade no período seguinte mesmo trocando de turma ou retorno após intervalo.",
    status: proposed,
  },
  "Aprovado / reprovado / saiu": {
    description:
      "Preservar a decisão acadêmica registrada e separar saída. Sem nota nem decisão, assumir continuidade sem registro acadêmico. Nunca inferir reprovação.",
    status: proposed,
  },
  "Frequência bruta": {
    description:
      "Presenças / marcações confirmadas válidas até hoje em São Paulo, sem aulas canceladas nem reposições. Exigir matrícula vigente na aula, como nos indicadores pedagógicos. A série anual por turma pode manter o dia da saída. Frequência compensada credita minutos em separado e preserva faltas.",
    status: proposed,
  },
  "Health score / risco": {
    description:
      "Proposta sem cálculo nestes fatos. Usar pesos versionados do indicador da escola e preservar a avaliação manual separada.",
    status: proposed,
  },
  "Margem / custo por aluno": {
    description:
      "Proposta sem cálculo nestes fatos. Previsto menos despesa por competência rateada por aluno-dia.",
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
    description:
      "Categoria LeadSource da oportunidade. Manter origem ausente separada de Outro (OTHER), sem enviar texto de detalhe.",
    status: proposed,
  },
  "Horário de negócio": {
    description: "Datas civis em America/Sao_Paulo, corte diário à meia-noite",
    status: proposed,
  },
} as const;

type Definition = {
  label: string;
  description: string;
  status: typeof decided | typeof proposed | `igual à tela ${string}`;
};
type Kind = "time" | "category" | "entity";
export type Unit = MeasureUnit;
export type Aggregation = "sum" | "count" | "count_distinct" | "avg" | "ratio";
type Dimension = Definition & {
  requires: "administrative" | "contracts-receivables" | "teacher-performance";
  name: string;
  kind: Kind;
  localOnly: boolean;
};
type Measure = Definition & {
  humanDescription: string;
  name: string;
  unit: Unit;
  aggregation: Aggregation;
  requires: "administrative" | "contracts-receivables" | "revenue-totals";
  expression: RawBuilder<number>;
};

export function dimension<const Name extends string>(
  name: Name,
  [requires, label, kind, description, status = proposed]: [
    Dimension["requires"],
    string,
    Kind,
    string,
    Definition["status"]?,
  ],
): Dimension & { name: Name } {
  return { name, label, kind, description, status, requires, localOnly: kind === "entity" };
}
export function measure<const Name extends string>(
  name: Name,
  [
    requires,
    label,
    unit,
    aggregation,
    description,
    humanDescription,
    expression,
    status = proposed,
  ]: [
    Measure["requires"],
    string,
    Unit,
    Aggregation,
    string,
    string,
    RawBuilder<number>,
    Definition["status"]?,
  ],
): Measure & { name: Name } {
  return {
    name,
    label,
    unit,
    aggregation,
    description,
    humanDescription,
    expression,
    status,
    requires,
  };
}
