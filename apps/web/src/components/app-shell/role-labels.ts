import type { StaffRole } from "@lazuli/auth/server";

/** The exact role names the account surfaces show (rail footer, account menu and its trigger). */
export const ROLE_LABELS: Record<StaffRole, string> = {
  SYSTEM_ADMIN: "Administração do sistema",
  ADMIN: "Administração",
  SECRETARY: "Secretaria",
  TEACHER: "Docente",
  FINANCE: "Financeiro",
};
