import type { CatalogReads } from "../../src/catalog/reads.js";

/** Canned procedure outputs keyed by dotted path, standing in for the read procedures. */
export type CannedReads = Record<string, (input: CannedInput) => CannedOutput>;
type CannedInput = { [key: string]: string | number | undefined } | undefined;
type CannedOutput = object;

export type RecordedCall = { path: string; input: CannedInput };

/**
 * A stand-in for the catalog's read caller that records every procedure path an item calls and
 * answers from `canned`. A path without a canned answer rejects, so nothing passes unnoticed.
 */
export function recordingReads(canned: CannedReads): {
  reads: CatalogReads;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const node = (path: string[]): CatalogReads =>
    new Proxy<CatalogReads>(function caller(): void {} as never, {
      get: (_target, segment) =>
        typeof segment === "string" ? node([...path, segment]) : undefined,
      apply: (...args: [CatalogReads, object, CannedInput[]]) => {
        const [input] = args[2];
        const dotted = path.join(".");
        calls.push({ path: dotted, input });
        const answer = canned[dotted];
        return answer === undefined
          ? Promise.reject(new Error(`no canned answer for ${dotted}`))
          : Promise.resolve(answer(input));
      },
    });
  return { reads: node([]), calls };
}

export const SEMESTERS = {
  today: "2026-12-13",
  periods: [
    {
      id: "00000000-0000-0000-0000-00000000d002",
      period: "2026.2",
      previous: "2026.1",
      start: "2026-08-01",
      end: "2026-12-20",
    },
    {
      id: "00000000-0000-0000-0000-00000000d001",
      period: "2026.1",
      previous: null,
      start: "2026-02-01",
      end: "2026-06-30",
    },
  ],
};

function statistic(
  value: number | null,
  covered: number,
): { value: number | null; covered: number } {
  return { value, covered };
}

export function indicatorGroups(group: string | number | undefined): object {
  const labels =
    group === "teacher" ? ["Professora Ana", "Professor Beto"] : ["Até 11 anos", "12 a 17 anos"];
  return {
    groups: [
      {
        id: "g1",
        label: labels[0],
        base: 12,
        score: statistic(81.25, 12),
        attendance: statistic(88.123, 11),
        grades: statistic(7.5, 10),
        occurrences: statistic(3, 4),
        components: [],
      },
      {
        id: "g2",
        label: labels[1],
        base: 8,
        score: statistic(null, 0),
        attendance: statistic(null, 0),
        grades: statistic(null, 0),
        occurrences: statistic(null, 0),
        components: [],
      },
    ],
    weekly: [],
  };
}

export function analyticsFor(year: string | number | undefined): object {
  return {
    months: Array.from({ length: 12 }, (_unused, index) => ({
      month: `${year}-${String(index + 1).padStart(2, "0")}`,
      expectedCents: 100_000 + index,
      receivedCents: 50_050 * (index % 2),
      balanceCents: 49_950,
    })),
  };
}

export const CANNED: CannedReads = {
  "dashboard.pedagogicalPeriods": () => SEMESTERS,
  "dashboard.pedagogicalIndicators": (input) => indicatorGroups(input?.group),
  "finance.analytics": (input) => analyticsFor(input?.year),
};
