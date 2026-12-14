import copyPt from "../../i18n/pt";
/**
 * Copy of the chat lab, a SYSTEM_ADMIN test harness outside the navigation (issue #365, phase 2).
 * Kept beside the harness instead of the shared catalog: it is deleted when the product chat of
 * phase 4 replaces it.
 */
export const labCopy = {
  title: "Laboratório do chat",
  context: copyPt.chatCatalog,
  notConfiguredTitle: "Chat não configurado",
  notConfiguredDescription:
    "Defina ANTHROPIC_API_KEY ou OPENAI_API_KEY no .env deste ambiente e reinicie o servidor para conversar com o modelo.",
  statusFailed: "Não foi possível verificar a configuração do chat.",
  model: "Modelo",
  simulateFailure: "Simular falha da ferramenta",
  questionLabel: "Pergunta",
  questionPlaceholder: copyPt.chatAsk,
  ask: "Perguntar",
  stop: "Parar",
  emptyConversation: copyPt.chatAsk,
  you: "Você",
  assistant: "Assistente",
  thinking: "Aguardando o modelo…",
  requestFailed: "A resposta falhou.",
  retry: "Tentar novamente",
  usageTitle: "Uso por pessoa e dia",
  usageEmpty: "Nenhuma pergunta registrada nos últimos 30 dias.",
  usageFailed: "Não foi possível carregar o uso.",
  day: "Dia",
  person: "Pessoa",
  questions: "Perguntas",
  modelRequests: "Chamadas ao modelo",
  inputTokens: "Tokens de entrada",
  cachedTokens: "Em cache",
  outputTokens: "Tokens de saída",
  reasoningTokens: "Raciocínio",
  estimatedCost: "Custo estimado (US$)",
} as const;
