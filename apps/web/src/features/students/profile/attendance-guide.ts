import type { HintDefinition } from "~/features/guidance/model";

/** Hint for the attendance history. Update it when makeup scheduling changes. */
export const attendanceHints = {
  makeup: {
    id: "frequencia-repor-falta",
    label: "Precisa repor uma falta?",
    title: "Agendar reposição",
    body: "Feche este histórico e use o botão Agenda, no topo da ficha do aluno:",
    steps: [
      "Agenda → Novo atendimento",
      "Em Finalidade, escolha Reposição de falta e marque as faltas a repor",
      "Quando a presença na reposição é confirmada, a falta passa a contar como reposta",
    ],
  },
} as const satisfies Record<string, HintDefinition>;
