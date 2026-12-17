import type { Settings } from "./contracts.js";
type Signals = {
  team: boolean;
  current: boolean;
  grade: number | null;
  attendance: number | null;
  lateInstallment: boolean;
  materialOverdue: boolean;
};
const PERCENT = 100;
export function riskSignals(
  signals: Signals,
  limits: Settings["criteria"],
): { hold: string[]; warn: string[] } {
  const hold: string[] = [],
    warn: string[] = [];
  if (signals.team) hold.push("Risco informado pela equipe");
  if (!signals.current) return { hold, warn };
  const { grade, attendance } = signals;
  const rules = [
    [limits.grade, "Nota", grade !== null && grade < limits.gradeFloor],
    [
      limits.attendance,
      "Frequência",
      attendance !== null && attendance < limits.attendanceFloor / PERCENT,
    ],
    [limits.installment, "Parcela atrasada", signals.lateInstallment],
    [limits.material, "Material", signals.materialOverdue],
  ] as const;
  for (const [mode, label, hit] of rules) {
    if (hit && mode !== "off") (mode === "hold" ? hold : warn).push(label);
  }
  return { hold, warn };
}
