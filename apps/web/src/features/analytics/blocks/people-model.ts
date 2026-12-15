/*
 * The school's people as the fixed blocks draw them (issue #365): re-enrollment by stage, who waits
 * for a class beside the seats of the next semester, and the age bands. Pure, so the tests read it.
 */

export type Campaign = {
  confirmed: number;
  pending: number;
  notContinuing: number;
  total: number;
};

export type CampaignRow = Campaign & { id: string; label: string };

/**
 * The stages with most answers missing first. Past `limit`, the rest become one last row, so the
 * rows always add up to the whole campaign.
 */
export function campaignRows(
  groups: readonly (Campaign & { id: string | null; label: string })[],
  { limit, rest }: { limit: number; rest: string },
): CampaignRow[] {
  const rows = groups
    .map((group) => ({ ...group, id: group.id ?? group.label }))
    .toSorted(
      (first, second) =>
        second.pending - first.pending ||
        second.total - first.total ||
        first.label.localeCompare(second.label, "pt-BR", { numeric: true }),
    );
  if (rows.length <= limit) return rows;
  const shown = rows.slice(0, limit - 1);
  const hidden = rows.slice(limit - 1);
  const others: Campaign = {
    confirmed: sumOf(hidden, (row) => row.confirmed),
    pending: sumOf(hidden, (row) => row.pending),
    notContinuing: sumOf(hidden, (row) => row.notContinuing),
    total: sumOf(hidden, (row) => row.total),
  };
  return [...shown, { ...others, id: "rest", label: rest }];
}

type DemandStage = { id: string; label: string; waiting: number };
type SeatStage = { id: string; label: string; seats: number };
export type PlaceRow = DemandStage & SeatStage;

/**
 * Who waits for a regular class beside the seats the next semester still has, stage by stage.
 * Stages with the longest queue first; a stage with seats and no queue still appears, because it
 * is what the school can offer.
 */
export function placeRows(
  waiting: readonly DemandStage[],
  seats: readonly SeatStage[],
): PlaceRow[] {
  const rows = new Map<string, PlaceRow>();
  for (const { id, label, waiting: count } of waiting)
    if (count > 0) rows.set(id, { id, label, waiting: count, seats: 0 });
  for (const { id, label, seats: count } of seats) {
    const row = rows.get(id);
    if (row) row.seats = count;
    else if (count > 0) rows.set(id, { id, label, waiting: 0, seats: count });
  }
  return [...rows.values()].toSorted(
    (first, second) =>
      second.waiting - first.waiting ||
      second.seats - first.seats ||
      first.label.localeCompare(second.label, "pt-BR", { numeric: true }),
  );
}

export function sumOf<Row>(rows: readonly Row[], value: (row: Row) => number): number {
  return rows.reduce((sum, row) => sum + value(row), 0);
}

type SeatedClass = { id: string; name: string; occupancy: number; capacity: number };
export type OpenClass = SeatedClass & { free: number; filled: number };

const HALF = 0.5;

/**
 * The classes with room, the emptiest first: how full each one is, how many seats the school could
 * still give and how many classes have half of their seats or fewer taken.
 */
export function openClasses(classes: readonly SeatedClass[]): {
  rows: OpenClass[];
  free: number;
  halfEmpty: number;
} {
  const rows = classes
    .map((group) => ({
      ...group,
      free: Math.max(group.capacity - group.occupancy, 0),
      filled: group.capacity > 0 ? group.occupancy / group.capacity : 1,
    }))
    .filter((group) => group.free > 0)
    .toSorted(
      (first, second) =>
        first.filled - second.filled ||
        second.free - first.free ||
        first.name.localeCompare(second.name, "pt-BR", { numeric: true }),
    );
  return {
    rows,
    free: sumOf(rows, (row) => row.free),
    halfEmpty: rows.filter((row) => row.filled <= HALF).length,
  };
}

type Week = { week: string; present: number; marked: number };

/** The share of present marks in each week, every group together. */
export function weeklyPresence(rows: readonly Week[]): (Week & { share: number })[] {
  const weeks = new Map<string, Week>();
  for (const { week, present, marked } of rows) {
    const sum = weeks.get(week) ?? { week, present: 0, marked: 0 };
    weeks.set(week, { week, present: sum.present + present, marked: sum.marked + marked });
  }
  return [...weeks.values()]
    .filter((entry) => entry.marked > 0)
    .map((entry) => ({ ...entry, share: entry.present / entry.marked }))
    .toSorted((first, second) => first.week.localeCompare(second.week));
}

/** A drawing of the classroom needs records of at least half of the students behind it. */
export function enoughRecords({ covered, base }: { covered: number; base: number }): boolean {
  return base > 0 && covered / base >= HALF;
}
