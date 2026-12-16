import type { Result, Results } from "../result.js";
export type Engine = "sql" | "steps" | "ladder";
export type Calculate = (
  input: Record<string, unknown>,
  results: Results,
  engine: Engine,
  groups?: ReadonlyMap<string, ReadonlySet<string>>,
  signal?: AbortSignal,
) => Promise<Result> | Result;
