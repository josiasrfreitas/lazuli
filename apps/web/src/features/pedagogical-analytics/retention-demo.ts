import { demoPeriods } from "./demo";
import type { Group, Retention } from "./model";

export const scenarios = {
  reference: "Exemplo da escola",
  rise: "Alta acentuada",
  stable: "Dentro do histórico",
  volume: "Contagem sobe, taxa estável",
  compare: "Comparar Bia e João",
  evidence: "Zero, sem base e sem confirmação",
} as const;
export type Scenario = keyof typeof scenarios;
export const demoTeachers = ["Bia", "João"].map((id) => ({ id, label: id }));

type DemoCohort = {
  base: number;
  exited: number;
  transferred: number;
  entrants: number;
  terminated: number;
  due: number;
  renewals: string[];
};
const cohorts: Record<string, { expiry: string; groups: DemoCohort[] }> = {
  s1: {
    expiry: "2026-08-15",
    groups: [
      {
        base: 15,
        exited: 1,
        transferred: 2,
        entrants: 4,
        terminated: 1,
        due: 7,
        renewals: ["2026-09-02", "2026-09-05", "2026-09-12", "2026-09-15"],
      },
      {
        base: 5,
        exited: 1,
        transferred: 1,
        entrants: 1,
        terminated: 0,
        due: 3,
        renewals: ["2026-09-10", "2026-11-12"],
      },
    ],
  },
  s0: {
    expiry: "2026-02-15",
    groups: [
      { base: 9, exited: 1, transferred: 1, entrants: 3, terminated: 0, due: 4, renewals: [] },
      { base: 3, exited: 0, transferred: 0, entrants: 1, terminated: 0, due: 2, renewals: [] },
    ],
  },
  "s-1": {
    expiry: "2025-10-01",
    groups: [
      { base: 8, exited: 0, transferred: 0, entrants: 2, terminated: 0, due: 0, renewals: [] },
      { base: 0, exited: 0, transferred: 0, entrants: 1, terminated: 0, due: 0, renewals: [] },
    ],
  },
};

type Slice = DemoCohort & { teacher: string; age: string; pending: number };
type Sample = Pick<Slice, "base" | "exited"> & Partial<Slice>;
const adultBand = "18 anos ou mais";
const comparison: Sample[] = [
  { base: 2, exited: 1 },
  { teacher: "João", base: 100, exited: 5 },
  { age: adultBand, base: 8, exited: 0 },
  { teacher: "João", age: adultBand, base: 4, exited: 1 },
];
// Each sample represents a disjoint set of pupils with both attributes at the cut.
const examples: Record<Exclude<Scenario, "reference">, Sample[][]> = {
  rise: [[{ base: 100, exited: 2 }], [{ base: 100, exited: 2 }], [{ base: 100, exited: 12 }]],
  stable: [[{ base: 100, exited: 3 }], [{ base: 100, exited: 4 }], [{ base: 100, exited: 3 }]],
  volume: [[{ base: 50, exited: 2 }], [{ base: 50, exited: 2 }], [{ base: 100, exited: 4 }]],
  compare: [comparison, comparison, comparison],
  evidence: [[{ base: 8, exited: 0, pending: 2 }], [], [{ base: 20, exited: 0, entrants: 5 }]],
};
function slices(scenario: Scenario, { id, index }: { id: string; index: number }): Slice[] {
  const samples =
    scenario === "reference"
      ? cohorts[id]!.groups.map((row, position) => ({
          ...row,
          teacher: position ? "João" : "Bia",
          age: position ? adultBand : "12 a 17 anos",
          pending: Number(index === 0 && position === 0),
        }))
      : examples[scenario][index]!;
  return samples.map((row) => ({
    teacher: "Bia",
    age: "12 a 17 anos",
    pending: 0,
    transferred: 0,
    entrants: 0,
    terminated: 0,
    due: 0,
    renewals: [],
    ...row,
  }));
}
export function demoRetention({
  scenario,
  group,
  teachers,
  age,
  cutoff,
}: {
  scenario: Scenario;
  group: Group;
  teachers: string[];
  age: string;
  cutoff: string;
}): Retention[] {
  return demoPeriods.toReversed().flatMap((period, index) => {
    const members = slices(scenario, { id: period.id, index }).filter(
      (row) =>
        (teachers.length === 0 || teachers.includes(row.teacher)) && (!age || row.age === age),
    );
    const groups = new Map<string, Slice[]>();
    for (const row of members) {
      const id = group === "school" ? "school" : row[group];
      const entries = groups.get(id);
      if (entries) entries.push(row);
      else groups.set(id, [row]);
    }
    if (group === "school" && groups.size === 0) groups.set("school", []);
    return Array.from(groups, ([groupId, entries]) => {
      const sum = (key: Exclude<keyof DemoCohort, "renewals"> | "pending"): number =>
        entries.reduce((total, entry) => total + entry[key], 0);
      const dueAtCut = cutoff >= cohorts[period.id]!.expiry;
      return {
        ...period,
        groupId,
        label: group === "school" ? "Toda a escola" : groupId,
        base: sum("base"),
        pending: sum("pending"),
        exited: sum("exited"),
        both: sum("base") - sum("pending"),
        originOnly: sum("pending"),
        entrants: sum("entrants"),
        entrantExits: 0,
        terminated: sum("terminated"),
        transferred: sum("transferred"),
        due: dueAtCut ? sum("due") : 0,
        renewed: dueAtCut
          ? entries.flatMap((row) => row.renewals).filter((day) => day <= cutoff).length
          : 0,
      };
    });
  });
}
