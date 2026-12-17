import copyPt from "../../i18n/pt";

/** Copy of the chat's usage limits, shown to every person allowed to use the chat. */
export const chatUsageCopy = {
  trigger: "Limites de uso",
  heading: copyPt.chatUsageHeading,
  description: copyPt.chatUsageDescription,

  ring: copyPt.chatUsageRing,
  rings: copyPt.chatUsageRings,
  allowance: copyPt.chatUsageAllowance,
  allowanceUsed: copyPt.chatUsageAllowanceUsed,
  allowanceWorth: copyPt.chatUsageAllowanceWorth,
  week: copyPt.week,
  near: copyPt.chatUsageNear,
  reached: copyPt.chatUsageReached,
  renewsIn: copyPt.chatUsageRenewsIn,
  renewsOn: "renova na",
  renewsOnSunday: "renova no",
  hours: "h",
  minutes: "min",
  lessThanAMinute: copyPt.chatUsageRenewsSoon,
  failed: "Não foi possível carregar seus limites.",
  exempt: copyPt.chatUsageExempt,
  of: "de",

  estimated: copyPt.chatUsageEstimated,
  monthReachedTitle: "A escola atingiu o limite mensal do chat",
  weekReachedTitle: "Você atingiu o limite da semana",
  reachedDescription: "Nenhuma pergunta foi enviada ao assistente.",
  renewsAt: "O chat volta a responder",
  at: "às",
  notEnabledTitle: "O chat não está habilitado para o seu perfil",
  notEnabledDescription: "Fale com a administração da escola se precisar usar o chat.",
  sessionForbiddenTitle: "Esta conversa pertence a outra pessoa",
  sessionForbiddenDescription: "Comece uma nova conversa para continuar.",
} as const;
