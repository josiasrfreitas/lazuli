/** The formation's own page of one placement, where its class is looked at and changed. */
export const placementHref = ({ id, semesterId }: { id: string; semesterId: string }): string =>
  `/turmas/formacao/pessoa/${id}?semestre=${semesterId}`;

/** The first class is chosen where the studies are. */
export const firstClassHref = (studentId: string): string =>
  `/alunos/${studentId}?secao=pedagogico&definirTurma=1`;
