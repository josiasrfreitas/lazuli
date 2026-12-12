import type { HintDefinition } from "~/features/guidance/model";

/** Hint for the negotiation dialog. Update it when the negotiable conditions change. */
export const treatmentHints = {
  conditions: {
    id: "tratativa-condicoes",
    label: "O que dá para negociar?",
    title: "Condições do acordo",
    body: "Marque as parcelas vencidas. Para cada uma aparecem Redução de encargos e o botão Perdoar encargos, que zera os encargos de atraso. Suspensão da cobrança adia a cobrança até a data que você escolher. O valor principal da parcela não muda aqui; para reduzir a mensalidade, use Renegociar / rescindir na ficha do aluno.",
  },
} as const satisfies Record<string, HintDefinition>;
