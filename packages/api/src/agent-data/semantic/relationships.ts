import type { FactDimension } from "./dimensions.js";

// Edges are server-owned. The mapped dimension supplies both SQL and privacy classification.
// A student's class and contract are resolved at the event date. A path has at most three nodes.
type Axis = FactDimension["name"];
const graph = {
  aluno: { turma: "turma", contrato: null, pagador: "pagador_contrato" },
  turma: {
    professor: "professor",
    estagio: "estagio_turma",
    semestre: "semestre_turma",
    horario: "horario_turma",
    formato: "formato_turma",
  },
  estagio: { trilha: "trilha_turma" },
  contrato: { pagador: "pagador_contrato" },
} as const satisfies Record<string, Record<string, Axis | null>>;

type Root = "aluno" | "turma";
type Edge = keyof typeof graph;
type Path = `${Root}.${string}`;
function outgoing(node: string): [string, Axis | null][] {
  return Object.hasOwn(graph, node) ? Object.entries(graph[node as Edge]) : [];
}
function declaredPaths(): Map<Path, Axis> {
  const result = new Map<Path, Axis>();
  for (const root of ["aluno", "turma"] as const) {
    for (const [next, axis] of Object.entries(graph[root])) {
      if (axis) result.set(`${root}.${next}`, axis);
      for (const [last, field] of outgoing(next)) {
        if (field) result.set(`${root}.${next}.${last}`, field);
      }
    }
  }
  return result;
}
const paths = declaredPaths();
export const pathNames = [...paths.keys()] as [Path, ...Path[]];
export function resolveAxis(name: Axis | Path): Axis {
  return paths.get(name as Path) ?? (name as Axis);
}
export function pathsFor(axes: readonly string[]): Path[] {
  return pathNames.filter((path) => axes.includes(resolveAxis(path)));
}
