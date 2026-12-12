import type { HintDefinition } from "~/features/guidance/model";

/** Hint for the class roster. Update it when roster actions change. */
export const rosterHints = {
  pauseOrMove: {
    id: "turma-pausar-trocar",
    label: "Aluno vai trancar ou trocar de turma?",
    title: "Pausar, encerrar ou retomar o vínculo",
    body: "Clique em ⋯ na linha do aluno. Pausar ou encerrar vínculo tem as opções Pausar (trancamento) e Encerrar (saída da turma). Quando o aluno pausado volta, use Retomar matrícula no mesmo menu: dá para escolher outra turma de destino.",
  },
} as const satisfies Record<string, HintDefinition>;
