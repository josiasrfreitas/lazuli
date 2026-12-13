/**
 * Copy of the AI Elements trial, a SYSTEM_ADMIN test harness outside the navigation (issue #365).
 * Kept beside the harness instead of the shared catalog: it is deleted with the trial.
 */
export const elementsCopy = {
  title: "Laboratório do chat · AI Elements",
  context: "Teste dos componentes do shadcn/ui · dados fictícios · fora da navegação",
  conversationLabel: "Conversa",
  scrollToEnd: "Ir para a mensagem mais recente",
  promptLabel: "Pergunta",
  promptHint: "Enter envia · Shift+Enter quebra a linha",
  model: "Modelo",
  priceInput: "entrada",
  priceOutput: "saída",
  pricePerMillion: "por 1M tokens",
  modelsFailed: "Não foi possível carregar os modelos.",
  usageHeading: "Uso e custo · visível só para SYSTEM_ADMIN",
  totalsTitle: "Total por pessoa em todo o período registrado",
  totalsEmpty: "Nenhuma pergunta registrada.",
  send: "Enviar pergunta",
  stop: "Parar resposta",
  toolRunning: "Consultando matrículas…",
  toolDone: "Matrículas consultadas",
  toolInterrupted: "Consulta de matrículas interrompida",
  periodSeparator: "a",
  openLink: "abre em nova aba",
} as const;
