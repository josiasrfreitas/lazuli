import { teachingMinutes } from "../../packages/domain/src/teacher-schedule.js";
import type { Row } from "./contract.js";

// Future app query. A clock minute belongs to a teacher once, even if several
// students receive makeups in the same lesson. Keep activity membership visible.
export function carga(lessons: Row[], appointments: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of [...lessons, ...appointments]) {
    if (!row.professor || row.situacao === "CANCELLED") continue;
    const key = row.professor + "/" + row.data;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const result: Row[] = [];
  for (const group of groups.values()) {
    const boundaries = [...new Set(group.flatMap((r) => [String(r.hora), String(r.fim)]))].sort();
    for (let i = 1; i < boundaries.length; i++) {
      const start = boundaries[i - 1]!,
        end = boundaries[i]!;
      const active = group.filter((r) => String(r.hora) <= start && String(r.fim) >= end);
      if (!active.length) continue;
      const lesson = active.find((r) => !r.agendamento);
      const { professor, data, mes, dia_semana, turno } = lesson ?? active[0]!;
      const makeup = active.some((r) => r.tipo === "MAKEUP");
      const test = active.some((r) => r.tipo === "ASSESSMENT");
      const hours = teachingMinutes({ startTime: start, endTime: end }) / 60;
      result.push({
        data,
        mes,
        dia_semana,
        professor,
        turno,
        hora: start,
        fim: end,
        horas: hours,
        turma: lesson?.turma ?? null,
        estagio: lesson?.estagio ?? null,
        horas_turma: lesson ? hours : 0,
        horas_reposicao_fora_da_aula: !lesson && makeup ? hours : 0,
        atendimentos_durante_a_aula: lesson
          ? active.filter((r) => r.agendamento && r.hora === start).length
          : 0,
        horas_teste: !lesson && !makeup && test ? hours : 0,
        horas_outros: !lesson && !makeup && !test ? hours : 0,
        atividades: active.length,
        tipos: [...new Set(active.map((r) => r.tipo ?? "turma"))].sort().join("+"),
      });
    }
  }
  return result.sort(
    (a, b) =>
      String(a.data).localeCompare(String(b.data)) || String(a.hora).localeCompare(String(b.hora)),
  );
}
