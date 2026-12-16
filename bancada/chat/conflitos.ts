import type { Row } from "./contract.js";

// Future app query. Compare actual sessions (including changed dates) with enrollment intervals.
export function conflitos(
  destinos: Row[],
  aulas: Row[],
  matriculas: Row[],
  agendamentos: Row[],
  aluno?: string,
) {
  const occupied = new Map<string, Row[]>();
  for (const r of [...aulas, ...agendamentos]) {
    if (r.situacao === "CANCELLED") continue;
    const key = String(r.data);
    const group = occupied.get(key) ?? [];
    group.push(r);
    occupied.set(key, group);
  }
  const enrollments = matriculas.filter((r) => aluno && r.aluno === aluno);
  return destinos.flatMap((d) => {
    const overlap = (occupied.get(String(d.data)) ?? []).filter(
      (a) =>
        String(a.hora).slice(0, 5) < String(d.fim).slice(0, 5) &&
        String(a.fim).slice(0, 5) > String(d.hora).slice(0, 5),
    );
    const classes = new Set(overlap.map((a) => a.turma).filter(Boolean));
    classes.add(d.turma);
    if (
      aluno &&
      (overlap.some((a) => a.aluno === aluno) ||
        enrollments.some(
          (m) =>
            classes.has(m.turma) &&
            String(m.entrada) <= String(d.data) &&
            (!m.saida || String(m.saida) > String(d.data)),
        ))
    )
      return [];
    return [{ ...d, aluno: aluno ?? null, turmas_em_conflito: [...classes].join(",") }];
  });
}
