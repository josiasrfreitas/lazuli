import copyPt from "../../i18n/pt";
/** Copy the chat and the Lápis settings share: who speaks, errors and the usage table. */
export const labCopy = {
  you: "Você",
  assistant: "Assistente",
  requestFailed: "A resposta falhou.",
  retry: "Tentar novamente",
  usageTitle: copyPt.lapisSheetUsageTitle,
  usageEmpty: copyPt.lapisSheetUsageEmpty,
  usageFailed: copyPt.lapisSheetUsageFailed,
  day: copyPt.day,
  person: copyPt.lapisSheetPerson,
  questions: copyPt.lapisSheetQuestions,
  modelRequests: copyPt.lapisSheetModelRequests,
  inputTokens: copyPt.lapisSheetInputTokens,
  cachedTokens: copyPt.lapisSheetCachedTokens,
  outputTokens: copyPt.lapisSheetOutputTokens,
  reasoningTokens: copyPt.lapisSheetReasoningTokens,
  estimatedCost: copyPt.lapisSheetEstimatedCost,
} as const;
