// Closed paths only. A path selects a semantic axis, never an SQL identifier supplied by a caller.
export const paths = {
  "aluno.turma": "turma",
  "turma.professor": "professor",
  "aluno.turma.professor": "professor",
  "turma.estagio": "estagio_turma",
  "aluno.turma.estagio": "estagio_turma",
  "turma.estagio.trilha": "trilha_turma",
  "turma.semestre": "semestre_turma",
  "aluno.turma.semestre": "semestre_turma",
  "turma.horario": "horario_turma",
  "turma.formato": "formato_turma",
  "aluno.contrato.pagador": "pagador_contrato",
  "aluno.pagador": "pagador_contrato",
} as const;
export type Path = keyof typeof paths;
export const pathNames = Object.keys(paths) as [Path, ...Path[]];
export function pathsFor(axes: readonly string[]): Path[] {
  return pathNames.filter((path) => axes.includes(paths[path]));
}
