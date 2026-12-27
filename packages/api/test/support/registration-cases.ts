type Agreement = { term?: [string, string]; endedOn?: string; renews?: string };
type Stay = { entry: string; exit?: string; half: 1 | 2 };
export type RegistrationCase = {
  name: string;
  contracts: Record<string, Agreement>;
  classes: Record<string, Stay>;
  /** Worked out by hand: the contracts of each class, "own" without any, "review" when unclear. */
  expected: Record<string, string[] | "own" | "review">;
  /** Contracts that have to be looked at themselves. */
  review?: string[];
};
const FIRST: [string, string] = ["2026-01-01", "2026-06-30"];
const SECOND: [string, string] = ["2026-07-01", "2026-12-31"];
const YEAR: [string, string] = ["2026-01-01", "2026-12-31"];
/** Semesters go from 1 January to 30 June and from 1 July to 31 December, both days included. */
export const REGISTRATION_CASES: RegistrationCase[] = [
  {
    name: "renews and changes class on the same day",
    contracts: { old: { term: FIRST }, renewal: { term: SECOND, renews: "old" } },
    classes: {
      before: { entry: "2026-02-01", exit: "2026-07-01", half: 1 },
      after: { entry: "2026-07-01", half: 2 },
    },
    expected: { before: ["old"], after: ["renewal"] },
  },
  {
    name: "renews and stays in the same class",
    contracts: {
      old: { term: ["2026-01-01", "2026-08-31"] },
      renewal: { term: ["2026-09-01", "2027-08-31"], renews: "old" },
    },
    classes: { same: { entry: "2026-07-05", half: 2 } },
    expected: { same: ["old", "renewal"] },
  },
  {
    name: "leaves on the day the renewal begins",
    contracts: { old: { term: FIRST }, renewal: { term: SECOND, renews: "old" } },
    classes: { only: { entry: "2026-02-01", exit: "2026-07-01", half: 1 } },
    expected: { only: ["old"] },
  },
  {
    name: "is in class on the last day of the semester, when the contract begins",
    contracts: { late: { term: ["2026-06-30", "2026-12-31"] } },
    classes: { first: { entry: "2026-02-01", half: 1 } },
    expected: { first: ["late"] },
  },
  {
    name: "enters and leaves on the day the renewal begins",
    contracts: { old: { term: FIRST }, renewal: { term: SECOND, renews: "old" } },
    classes: { moment: { entry: "2026-07-01", exit: "2026-07-01", half: 2 } },
    expected: { moment: ["renewal"] },
  },
  {
    name: "has two contracts over each other",
    contracts: { one: { term: FIRST }, two: { term: ["2026-03-01", "2026-12-31"] } },
    classes: {
      between: { entry: "2026-02-01", exit: "2026-06-30", half: 1 },
      later: { entry: "2026-07-05", half: 2 },
    },
    expected: { between: "review", later: ["two"] },
  },
  {
    name: "takes two courses, each with its contract",
    contracts: { one: { term: YEAR }, two: { term: YEAR } },
    classes: { english: { entry: "2026-07-05", half: 2 }, other: { entry: "2026-07-05", half: 2 } },
    expected: { english: "review", other: "review" },
  },
  {
    name: "takes two courses under one contract",
    contracts: { one: { term: YEAR } },
    classes: { english: { entry: "2026-07-05", half: 2 }, other: { entry: "2026-07-05", half: 2 } },
    expected: { english: ["one"], other: ["one"] },
  },
  {
    name: "has a contract that ends before it begins",
    contracts: { reversed: { term: ["2026-11-01", "2026-08-01"] } },
    classes: { any: { entry: "2026-07-05", half: 2 } },
    expected: { any: "review" },
    review: ["reversed"],
  },
  {
    name: "has a reversed contract beside a good one",
    contracts: { good: { term: YEAR }, reversed: { term: ["2026-11-01", "2026-08-01"] } },
    classes: { any: { entry: "2026-07-05", half: 2 } },
    expected: { any: "review" },
    review: ["reversed"],
  },
  {
    name: "has a contract without dates",
    contracts: { vague: {} },
    classes: { any: { entry: "2026-07-05", half: 2 } },
    expected: { any: "review" },
  },
  {
    name: "has a contract without dates beside a good one",
    contracts: { good: { term: YEAR }, vague: {} },
    classes: { any: { entry: "2026-07-05", half: 2 } },
    expected: { any: "review" },
  },
  {
    name: "comes back after a year away",
    contracts: {
      old: { term: ["2024-01-01", "2024-12-31"] },
      now: { term: YEAR, renews: "old" },
    },
    classes: {
      past: { entry: "2024-02-01", exit: "2024-06-30", half: 1 },
      back: { entry: "2026-02-01", half: 1 },
    },
    expected: { past: ["old"], back: ["now"] },
  },
  {
    name: "studied in the year away without a contract",
    contracts: { old: { term: ["2024-01-01", "2024-12-31"] }, now: { term: YEAR } },
    classes: { away: { entry: "2025-02-01", half: 1 } },
    expected: { away: "own" },
  },
  {
    name: "terminates and signs again on the same day",
    contracts: {
      old: { term: YEAR, endedOn: "2026-08-10" },
      again: { term: ["2026-08-10", "2027-08-09"] },
    },
    classes: { same: { entry: "2026-07-05", half: 2 } },
    expected: { same: ["old", "again"] },
  },
  {
    name: "enters a class after the contract was terminated",
    contracts: { gone: { term: YEAR, endedOn: "2026-04-15" } },
    classes: {
      during: { entry: "2026-02-01", exit: "2026-04-15", half: 1 },
      after: { entry: "2026-07-05", half: 2 },
    },
    expected: { during: ["gone"], after: "own" },
  },
  {
    name: "has a contract closed long after its last day",
    contracts: { old: { term: FIRST, endedOn: "2026-08-10" } },
    classes: { after: { entry: "2026-07-05", half: 2 } },
    expected: { after: "own" },
  },
  {
    name: "studies before the contract begins",
    contracts: { late: { term: ["2026-03-01", "2026-12-31"] } },
    classes: { early: { entry: "2026-02-01", half: 1 } },
    expected: { early: ["late"] },
  },
];
