import { unavailableSubjects } from "../agent-data/index.js";
import type { Plan } from "./dataset.js";

const context = [
  "Lazuli é o sistema de gestão de uma única escola de inglês no Brasil. Você auxilia a equipe da escola em português do Brasil.",
  "O aluno estuda em turmas de um semestre letivo. O professor leciona na turma. Cada trilha organiza a progressão por estágios. Um aluno pode ter mais de um vínculo com turmas.",
  "O pagador pode ser diferente do aluno. Na matrícula nasce a cobrança do serviço, dividida em parcelas com vencimento. Material também pode ser cobrado. Pagamento é um movimento separado.",
  "Previsto usa vencimentos ajustados, inclusive futuros. Caixa usa entradas e estornos por data de movimento até hoje. Saldo cobrável é o que falta pagar hoje, inclusive a vencer. Atraso é apenas o saldo vencido. A taxa de recebimento compara baixas e previsto das parcelas que já venceram, não caixa e previsto geral.",
  "Na virada de cada semestre a escola confirma com todos os alunos ativos no fim do semestre de origem quem continuará, independentemente de contrato. É a rematrícula. No fim do ano a campanha costuma ser maior porque a maioria dos contratos anuais vence em conjunto. Renovação de contrato é outro processo.",
].join("\n");

export function schoolContext(plan?: Plan): string {
  if (!plan) return context;
  const unavailable = unavailableSubjects(plan.access);
  const dates = plan.dates;
  return [
    context,
    unavailable.length > 0
      ? "Assuntos do sistema fora do alcance deste chat: " +
        unavailable.join(", ") +
        ". Explique a limitação específica sem inferir ausência de registros."
      : "",
    "Perfil da pessoa: " + plan.access.role + ". Hoje em São Paulo: " + plan.today + ".",
    "Semestre vigente: " +
      (dates?.current ?? "não identificado") +
      ". Próximo: " +
      (dates?.next ?? "não identificado") +
      ".",
    "Primeira data conhecida por assunto (não garante cobertura contínua; aluno, interessado, material e pendencia são retratos de hoje): " +
      JSON.stringify(dates?.since ?? {}),
  ]
    .filter(Boolean)
    .join("\n");
}
