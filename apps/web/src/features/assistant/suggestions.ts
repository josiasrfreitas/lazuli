import copyPt from "../../i18n/pt";

/** What fits under the composer without pushing it up. */
const PLACES = 4;

/**
 * Questions offered at the start, the preferred ones first. Each names the source that answers
 * it and only shows for who can read that source, as the server says.
 */
const SUGGESTIONS = [
  { subject: "lista_turmas", question: copyPt.assistantExampleSeats },
  { subject: "lista_parcelas", question: copyPt.assistantExampleOverdue },
  { subject: "lista_recebimentos", question: copyPt.assistantExampleRevenue },
  { subject: "lista_reposicoes", question: copyPt.assistantExampleMakeups },
  { subject: "lista_horarios", question: copyPt.assistantExampleOpenSlots },
  { subject: "lista_alunos", question: copyPt.assistantExampleStudents },
  { subject: "lista_parcelas", question: copyPt.assistantExampleDue },
] as const;

export function suggestionsFor(subjects: readonly string[]): string[] {
  return SUGGESTIONS.filter(({ subject }) => subjects.includes(subject))
    .slice(0, PLACES)
    .map(({ question }) => question);
}
