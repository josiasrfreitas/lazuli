type ClassPlan = { id: string; active: boolean; enrolledStudentIds: readonly string[] };
type OrganizationBoard = {
  semester: { formationRiskLimit: number };
  placements: readonly {
    planId: string | null;
    studentId: string;
    declinedAt: Date | string | null;
    confirmation: string;
    entryStatus: string | null;
    continuity: string | null;
  }[];
  waitingLeads: readonly { allocationPlanId: string | null }[];
};
type Period = { id: string; startDate: Date | string; endDate: Date | string };

const ISO_DATE_LENGTH = 10;
const dateOnly = (date: Date | string): string =>
  typeof date === "string"
    ? date.slice(0, ISO_DATE_LENGTH)
    : date.toISOString().slice(0, ISO_DATE_LENGTH);

export function planMetrics(
  board: OrganizationBoard,
  plan: ClassPlan,
): {
  expected: number;
  confirmed: number;
  preconfirmed: number;
  pending: number;
  leads: number;
} {
  const confirmed = new Set(plan.enrolledStudentIds);
  const preconfirmed = new Set<string>();
  const pending = new Set<string>();
  for (const row of board.placements) {
    if (row.planId !== plan.id) continue;
    if (row.declinedAt) {
      confirmed.delete(row.studentId);
    } else if (row.confirmation === "CONFIRMED") {
      if (row.entryStatus === "SCHEDULED") confirmed.add(row.studentId);
    } else if (row.confirmation === "PRECONFIRMED") {
      preconfirmed.add(row.studentId);
    } else if (row.continuity !== "CHANGE" && row.continuity !== "LEAVING") {
      pending.add(row.studentId);
    }
  }
  for (const id of confirmed) preconfirmed.delete(id);
  return {
    expected: confirmed.size + preconfirmed.size,
    confirmed: confirmed.size,
    preconfirmed: preconfirmed.size,
    pending: pending.size,
    leads: board.waitingLeads.filter((lead) => lead.allocationPlanId === plan.id).length,
  };
}

export function atRisk(board: OrganizationBoard, plan: ClassPlan): boolean {
  return plan.active && planMetrics(board, plan).expected < board.semester.formationRiskLimit;
}

export function resolveSemesterId({
  selectedPeriod,
  periods,
  today,
}: {
  selectedPeriod: string;
  periods: readonly Period[];
  today: string;
}): string {
  const current = periods.find(
    (period) => dateOnly(period.startDate) <= today && dateOnly(period.endDate) >= today,
  );
  const period =
    selectedPeriod === "proximo"
      ? periods.findLast((candidate) => dateOnly(candidate.startDate) > today)
      : (periods.find((candidate) => candidate.id === selectedPeriod) ??
        current ??
        periods.findLast((candidate) => dateOnly(candidate.endDate) >= today) ??
        periods[0]);
  return period?.id ?? "";
}
