import type { HintDefinition } from "~/features/guidance/model";

/**
 * Hints for actions buried in the student's Financeiro tab. Update them in the same change
 * when "Outras ações" or the renegotiation and reversal dialogs change.
 */
export const studentFinanceHints = {
  renegotiate: {
    id: "aluno-financeiro-renegociar",
    label: "Precisa renegociar?",
    title: "Renegociar ou rescindir o contrato",
    body: "Fica em Outras ações. Reduzir mensalidade baixa o valor das parcelas que você selecionar (não aumenta). Rescindir contrato encerra o contrato e as turmas escolhidas: a multa padrão é 20% e pode ser reduzida ou zerada, assim como os encargos. A rescisão não pode ser desfeita.",
    steps: ["Outras ações", "Renegociar / rescindir", "Reduzir mensalidade ou Rescindir contrato"],
  },
  reversePayment: {
    id: "aluno-financeiro-estornar",
    label: "Recebimento lançado errado?",
    title: "Cancelar ou estornar um recebimento",
    body: "Na aba Financeiro, use Outras ações → Cancelar / estornar recebimento. Cancelar recebimento corrige um lançamento feito por engano. Estorno registra uma devolução que já foi feita ao responsável, na data em que aconteceu.",
  },
} as const satisfies Record<string, HintDefinition>;
