const MEDIAN = 0.5;
const P95 = 0.95;

export type BenchmarkPercentiles = { p50: number; p95: number };

// Nearest-rank percentiles, rounded to one decimal place after selecting the observation.
export function benchmarkPercentiles(values: readonly number[]): BenchmarkPercentiles {
  if (values.length === 0) throw new Error("No benchmark samples.");
  const ordered = values.toSorted((left, right) => left - right);
  function at(fraction: number): number {
    const index = Math.ceil(ordered.length * fraction) - 1;
    return Number(ordered.at(index)!.toFixed(1));
  }
  return { p50: at(MEDIAN), p95: at(P95) };
}
