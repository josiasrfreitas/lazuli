import type { HintDefinition } from "~/features/guidance/model";

/**
 * Hints for Recebíveis and the payment dialog. Update them in the same change when
 * negotiation, partial payments or payment methods change.
 */
export const installmentHints = {
  negotiate: {
    id: "recebiveis-negociar",
    label: "Responsável quer negociar?",
    title: "Negociar parcelas vencidas",
    body: "Clique no ícone de aperto de mãos na linha da parcela, ou marque várias parcelas e use Negociar na barra que aparece embaixo. Só parcelas vencidas entram no acordo: dá para reduzir ou perdoar os encargos de atraso e suspender a cobrança até uma nova data.",
  },
  twoMethods: {
    id: "pagamento-duas-formas",
    label: "Pagou com duas formas?",
    title: "Pagamento dividido (ex.: parte no Pix, parte no cartão)",
    body: "Cada registro aceita uma forma de pagamento. Registre em duas vezes:",
    steps: [
      "Em Valor recebido, digite só a parte paga na primeira forma e escolha essa forma.",
      "Registre. A parcela fica como Parcial.",
      "Abra Registrar pagamento de novo para a mesma parcela e lance o restante com a segunda forma.",
    ],
  },
} as const satisfies Record<string, HintDefinition>;
