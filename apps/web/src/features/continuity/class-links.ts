import { financeLink } from "../students/finance-link";

/** The formation's own page of one placement, where its class is looked at and changed. */
export const placementHref = ({ id, semesterId }: { id: string; semesterId: string }): string =>
  `/turmas/formacao/pessoa/${id}?semestre=${semesterId}`;

/** Chooses a class for the enrollment that has none, or for a new one, without leaving the student. */
export const chooseClassHref = (studentId: string): string =>
  financeLink(studentId, { escolherTurma: "1" });

/** Whoever is being registered chooses the first class in its own step. */
export const firstClassHref = (studentId: string): string =>
  `/alunos/${studentId}?secao=pedagogico&definirTurma=1`;
