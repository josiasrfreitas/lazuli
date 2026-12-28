import type { Row } from "../result.js";

export type JoinMeasures = {
  track(matches: Row[]): void;
  columns(extras: readonly (readonly [string, string])[]): string[];
};
export function joinedMeasures(left: string[], right: string[] = []): JoinMeasures {
  const seen = new Set<Row>();
  let repeatedLeft = false;
  let repeatedRight = false;
  return {
    track(matches: Row[]) {
      repeatedLeft ||= matches.length > 1;
      for (const match of matches) {
        repeatedRight ||= seen.has(match);
        seen.add(match);
      }
    },
    columns(extras: readonly (readonly [string, string])[]) {
      const kept = repeatedLeft ? [] : left;
      if (repeatedRight) return kept;
      return [...kept, ...extras.flatMap(([name, out]) => (right.includes(name) ? [out] : []))];
    },
  };
}
