import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { useStaffAccess } from "~/lib/staff-access-context";
import type { RouterInputs } from "@lazuli/api";
import type { Group, Period, Retention } from "./model";
import { demoRetention, demoTeachers, type Scenario } from "./retention-demo";

type Input = RouterInputs["dashboard"]["pedagogicalRetention"];
export type AgeBand = NonNullable<Input["ageBand"]>;
export type Filters = { group: Group; teacherIds: string[]; age: AgeBand | "all" };
export type Option = { id: string; label: string };
export type Series = { label: string; groupId: string; current: Retention; history: Retention[] };
export const ageLabels: Record<AgeBand | "all", string> = {
  all: copyPt.allAges,
  "Até 11 anos": copyPt.upTo11Years,
  "12 a 17 anos": copyPt.value12To17Years,
  "18 anos ou mais": copyPt.value18YearsOrMore,
  "Idade não informada": copyPt.ageNotInformed,
};
const school = { id: "school", label: copyPt.theWholeSchool };

function emptyRow(period: Period, option: Option): Retention {
  return {
    ...period,
    groupId: option.id,
    label: option.label,
    base: 0,
    both: 0,
    entrants: 0,
    entrantExits: 0,
    originOnly: 0,
    transferred: 0,
    exited: 0,
    pending: 0,
    terminated: 0,
    due: 0,
    renewed: 0,
  };
}

type Selection = {
  period: Period;
  periods: Period[];
  options: Option[];
  history: Retention[] | undefined;
};
function makeSeries(
  rows: Retention[] | undefined,
  { period, periods, options, history }: Selection,
): Series[] | undefined {
  if (!rows) return undefined;
  const byTurn = new Map(history?.map((row) => [`${row.id}/${row.groupId}`, row]));
  const current = new Map(
    rows.filter((row) => row.id === period.id).map((row) => [row.groupId, row]),
  );
  return options.map((option) => ({
    groupId: option.id,
    label: option.label,
    current: current.get(option.id) ?? emptyRow(period, option),
    history: history
      ? periods
          .toReversed()
          .map((term) => byTurn.get(`${term.id}/${option.id}`) ?? emptyRow(term, option))
      : [],
  }));
}

export type QueryState = { isError: boolean; refetch: () => void };
export type RetentionData = {
  teachers: Option[];
  teachersQuery: QueryState & { data: Option[] | undefined };
  currentQuery: QueryState;
  historyQuery: QueryState;
  cutoffQuery: QueryState;
  current: Series[] | undefined;
  hasHistory: boolean;
  renewalSeries: Series[] | undefined;
  hasRenewalHistory: boolean;
};
type Report = {
  period: Period;
  periods: Period[];
  today: string;
  cutoff: string;
  demo: boolean;
  scenario: Scenario;
  filters: Filters;
};
function groupOptions(
  { group, teacherIds, age }: Filters,
  { teachers, rows }: { teachers: Option[]; rows: Retention[] },
): Option[] {
  if (group === "school") return [school];
  if (group === "teacher" && teacherIds.length > 0)
    return teachers.filter((row) => teacherIds.includes(row.id));
  if (group === "age" && age !== "all") return [{ id: age, label: age }];
  return [
    ...new Map(rows.map((row) => [row.groupId, { id: row.groupId, label: row.label }])).values(),
  ];
}
function retentionInput({ group, teacherIds, age }: Filters): Input {
  return {
    group,
    ...(teacherIds.length > 0 ? { teacherIds } : {}),
    ...(age === "all" ? {} : { ageBand: age }),
  };
}
function useRows(
  report: Report,
  { through, periodId, enabled = true }: { through: string; periodId?: string; enabled?: boolean },
): QueryState & { rows: Retention[] | undefined } {
  const { filters, demo, scenario } = report;
  const query = trpc.dashboard.pedagogicalRetention.useQuery(
    {
      ...retentionInput(filters),
      through,
      ...(periodId ? { periodId } : {}),
    },
    { enabled: !demo && enabled },
  );
  const rows = demo
    ? demoRetention({
        scenario,
        group: filters.group,
        teachers: filters.teacherIds,
        age: filters.age === "all" ? "" : filters.age,
        cutoff: through,
      })
    : query.data?.rows;
  return { rows, isError: query.isError, refetch: () => void query.refetch() };
}
export function useRetentionData(report: Report): RetentionData {
  const { period, periods, today, cutoff, demo, filters } = report;
  // The teacher list feeds only the teacher filter, offered to who may see teacher performance.
  const byTeacher = useStaffAccess().can("teacher-performance");
  const teachersQuery = trpc.dashboard.pedagogicalRetentionTeachers.useQuery(undefined, {
    enabled: !demo && byTeacher,
  });
  const teachers = demo
    ? demoTeachers
    : [...(teachersQuery.data ?? []), { id: "unknown", label: copyPt.uninformedTeacher }];
  const historyQuery = useRows(report, { through: today });
  const currentQuery = useRows(report, {
    through: today,
    periodId: period.id,
    enabled: !historyQuery.rows,
  });
  const cutoffQuery = useRows(report, { through: cutoff, enabled: cutoff !== today });
  const current = historyQuery.rows ?? currentQuery.rows;
  const renewals = cutoff === today ? current : cutoffQuery.rows;
  const renewalHistory = cutoff === today ? historyQuery.rows : cutoffQuery.rows;
  const options = groupOptions(filters, { teachers, rows: current ?? renewals ?? [] });
  const selection = { options, period, periods };
  const series = makeSeries(current, { ...selection, history: historyQuery.rows });
  return {
    teachers,
    teachersQuery,
    historyQuery,
    currentQuery,
    cutoffQuery,
    current: series,
    hasHistory: Boolean(historyQuery.rows),
    renewalSeries:
      cutoff === today ? series : makeSeries(renewals, { ...selection, history: renewalHistory }),
    hasRenewalHistory: Boolean(renewalHistory),
  };
}
