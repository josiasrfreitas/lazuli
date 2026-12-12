import type { TourDefinition } from "~/features/guidance/model";

/**
 * Guide for "Revisão de vínculos", the multi-week confirmation of who follows to the next
 * Period. Update this file in the same change whenever the review's filters, batch or
 * publication rules change.
 */
export const reviewAnchors = {
  heading: "vinculos-titulo",
  scope: "vinculos-situacao",
  reasons: "vinculos-atencao",
  groups: "vinculos-turmas",
  formClass: "vinculos-formar-turma",
  batch: "vinculos-lote",
  options: "formacao-opcoes",
} as const;

export const linkReviewTour: TourDefinition = {
  id: "revisao-vinculos",
  title: "revisão de vínculos",
  summary: "Confirmar quem segue para o próximo período, em lotes",
  entry: "/turmas/formacao?visao=review",
  keywords: ["formacao de turmas", "vinculos", "proximo semestre"],
  steps: [
    {
      anchor: reviewAnchors.heading,
      title: "Quem segue no próximo período",
      body: "Aqui você confirma a turma de cada aluno no próximo período. É um trabalho de semanas: o que já foi confirmado fica salvo, então dá para fazer aos poucos. Só a seleção ainda não confirmada se perde ao sair.",
    },
    {
      anchor: reviewAnchors.scope,
      title: "Comece pelos pré-confirmados",
      body: "Em Situação do aluno, Pré-confirmados são os que podem seguir com a própria turma, sem impedimento. Continuidade bloqueada mostra quem tem algo pendente: contrato, notas, frequência, material ou risco de saída.",
    },
    {
      anchor: reviewAnchors.reasons,
      title: "Resolva o bloqueio na origem",
      body: "Pontos de atenção filtra pelo motivo. O bloqueio sai sozinho quando a causa muda, por exemplo quando o contrato é renovado na ficha do aluno.",
    },
    {
      anchor: reviewAnchors.groups,
      title: "Monte um lote",
      body: "Os alunos aparecem por turma. Marque Selecionar alunos na turma ou um por um; só entram no lote os que estão prontos. Clique no nome para ver os motivos e a proposta do aluno.",
    },
    {
      anchor: reviewAnchors.formClass,
      title: "Alunos sem turma",
      body: "Com o filtro Precisa escolher turma, Formar turma cria uma turma nova já com os alunos e interessados daquele estágio.",
    },
    {
      anchor: reviewAnchors.batch,
      title: "Confirme o lote",
      body: "Ver lote mostra quem será confirmado. Confirmar agenda a entrada na turma para o novo período, sem encerrar antes a turma atual. Confirmar a continuidade não renova o contrato.",
    },
    {
      anchor: reviewAnchors.options,
      title: "Ajustes da formação",
      body: "Nova turma, Atualizar turmas de origem, Limite de alunos para alerta e Reiniciar formação ficam neste menu.",
    },
  ],
};
