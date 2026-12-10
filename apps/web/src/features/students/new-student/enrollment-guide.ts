import type { TourDefinition } from "~/features/guidance/model";
import { contractSetupAnchors } from "~/features/contracts/contract-guide";

/**
 * Guide for the student intake ("matrícula"). Each step points at an element of one intake
 * stage; a tour opened on a stage shows only the steps visible there. Update this file in
 * the same change whenever the intake's stages, labels or rules change.
 */
export const enrollmentAnchors = {
  stages: "matricula-etapas",
  name: "matricula-nome",
  attachments: "matricula-anexos",
  entry: "matricula-entrada",
  placement: "matricula-nivelamento",
  classes: "matricula-turma",
} as const;

export const enrollmentTour: TourDefinition = {
  id: "matricula",
  title: "matrícula de aluno",
  summary: "Etapas do cadastro, turma deste ou do próximo semestre e contrato",
  entry: "/alunos",
  keywords: ["novo aluno", "cadastro de aluno"],
  steps: [
    {
      anchor: enrollmentAnchors.stages,
      title: "Quatro etapas",
      body: "Aluno, Endereço, Pedagógico e Contrato. Clique numa etapa para ir direto a ela. Faltou algo? Dá para concluir com pendências e terminar depois pelo botão Continuar cadastro, na lista de Alunos.",
    },
    {
      anchor: enrollmentAnchors.name,
      title: "Comece pelo nome",
      body: "Se a pessoa já é um interessado, escolha o nome na lista: os dados do lead vêm preenchidos. Se não aparecer, continue digitando para cadastrar um aluno novo.",
    },
    {
      anchor: enrollmentAnchors.attachments,
      title: "Documento preenche os dados",
      body: "Anexe a foto do RG ou CIN (também pelo celular) e o sistema preenche os campos. Revise antes de seguir.",
    },
    {
      anchor: enrollmentAnchors.entry,
      title: "Este semestre ou o próximo",
      body: "Neste semestre: escolha uma turma em andamento. Próximo semestre: o aluno entra na fila da turma e o contrato passa a começar no início do próximo período.",
    },
    {
      anchor: enrollmentAnchors.placement,
      title: "Já sabe inglês?",
      body: "Use Nivelamento para registrar o lead e agendar a prova. A turma é escolhida depois do resultado.",
    },
    {
      anchor: enrollmentAnchors.classes,
      title: "Escolha a turma",
      body: "Use os filtros acima (modalidade, formato, docente) para achar o horário. Sem turma agora? Siga para o contrato; a turma fica como pendência.",
    },
    {
      anchor: contractSetupAnchors.stepHeading,
      title: "Contrato em quatro partes",
      body: "Responsável e período, Mensalidades, Material didático e Conferir contrato. O material é cobrado à parte da mensalidade, com as próprias parcelas.",
    },
    {
      anchor: contractSetupAnchors.summary,
      title: "Resumo do contrato",
      body: "Mostra o que já foi combinado. Clique num item para voltar e corrigir aquela parte.",
    },
    {
      anchor: contractSetupAnchors.saveWithout,
      title: "Ainda sem acordo?",
      body: "Salve sem contrato: o aluno fica cadastrado com a pendência Contrato, e você conclui depois por Continuar cadastro.",
    },
  ],
};
