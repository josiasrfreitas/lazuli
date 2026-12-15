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

const EMPTY: Campaign = { confirmed: 0, pending: 0, notContinuing: 0, total: 0 };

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
      (a, b) =>
        b.pending - a.pending ||
        b.total - a.total ||
        a.label.localeCompare(b.label, "pt-BR", { numeric: true }),
    );
  if (rows.length <= limit) return rows;
  const shown = rows.slice(0, limit - 1);
  const others = rows.slice(limit - 1).reduce<Campaign>(
    (sum, row) => ({
      confirmed: sum.confirmed + row.confirmed,
      pending: sum.pending + row.pending,
      notContinuing: sum.notContinuing + row.notContinuing,
      total: sum.total + row.total,
    }),
    EMPTY,
  );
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
    (a, b) =>
      b.waiting - a.waiting ||
      b.seats - a.seats ||
      a.label.localeCompare(b.label, "pt-BR", { numeric: true }),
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
      (a, b) =>
        a.filled - b.filled ||
        b.free - a.free ||
        a.name.localeCompare(b.name, "pt-BR", { numeric: true }),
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
    .toSorted((a, b) => a.week.localeCompare(b.week));
}

/** A drawing of the classroom needs records of at least half of the students behind it. */
export function enoughRecords({ covered, base }: { covered: number; base: number }): boolean {
  return base > 0 && covered / base >= HALF;
}
