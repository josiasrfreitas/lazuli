import type { StaffUser } from "../trpc/context.js";
import { holdsCapability, isAdministrator } from "../trpc/rbac.js";
import { HOME_GROUPS, homeGroupCapability } from "./home-model.js";
export const pendingLabels = {
  overdue: "Parcelas em atraso",
  occurrences: "Ocorrências pendentes",
  health: "Score baixo",
  coverage: "Turmas sem docente",
  formation: "Turmas em risco",
  planning: "Planejamento a revisar",
  lessons: "Aulas sem registro",
  appointments: "Atendimentos sem registro",
  renewals: "Contratos a renovar",
  contracts: "Contratos a criar",
  materials: "Próximos livros a adquirir",
  students: "Alunos sem turma",
  documents: "Anexos cadastrais incompletos",
  nextClass: "Sem turma no próximo semestre",
  semester: "Entradas em turma por confirmar",
  placement: "Nivelamentos pendentes",
  allocation: "Interessados aguardando turma",
} as const;
export type PendingKey = keyof typeof pendingLabels;
export function permittedQueues(staff: StaffUser): PendingKey[] {
  if (!staff.isEnabled || !isAdministrator(staff)) return [];
  const keys: PendingKey[] = [...HOME_GROUPS, "formation", "overdue"];
  return keys.filter((key) => {
    if (key === "formation") return true;
    if (key === "overdue") return holdsCapability(staff, "contracts-receivables", "revenue-totals");
    if (key === "lessons") return holdsCapability(staff, "teacher-performance");
    const cap = homeGroupCapability(key);
    return !cap || holdsCapability(staff, cap);
  });
}
