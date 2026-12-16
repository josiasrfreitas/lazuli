import type { Row } from "./contract.js";
import { Feedback, norm } from "./gate.js";
export const registros = new Set([
  "lista_alunos",
  "lista_matriculas",
  "lista_movimentos",
  "lista_rematriculas",
  "lista_turmas",
  "lista_notas",
  "lista_ocorrencias",
  "lista_pendencias",
  "lista_visitas",
]);
export const weekday = "dia_da_semana_do_registro";
export function grade(name: string, rows: Row[], schedule: Row[], classes: Row[]) {
  const classesById = new Map(classes.map((r) => [r.turma, r]));
  const days = new Map<string, Set<string>>();
  for (const h of schedule) {
    if (typeof h.turma !== "string" || typeof h.dia !== "string") continue;
    const found = days.get(h.turma) ?? new Set<string>();
    found.add(h.dia);
    days.set(h.turma, found);
  }
  return rows.map(({ dia_semana, ...r }): Row => ({
    ...r,
    ...(name === "lista_alunos"
      ? {
          professor: classesById.get(r.turma)?.professor ?? null,
          nivel: classesById.get(r.turma)?.nivel ?? null,
          trilha: classesById.get(r.turma)?.trilha ?? null,
        }
      : {}),
    [weekday]: dia_semana ?? null,
    dias_da_turma: [...(days.get(String(r.turma)) ?? [])].join(", ") || null,
    ...(name === "lista_rematriculas"
      ? { estagio_atual: classesById.get(r.turma)?.estagio ?? null }
      : {}),
  }));
}
export function schoolDay(value: unknown) {
  if (typeof value !== "string") throw new Feedback("Informe um dia da semana em dias_da_turma.");
  const d = norm(value).replace(/[- ]feira$/, "");
  if (!["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"].includes(d))
    throw new Feedback("Use um dia, por exemplo terça, em dias_da_turma.");
  return d;
}
