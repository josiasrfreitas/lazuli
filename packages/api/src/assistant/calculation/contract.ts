import type { JsonValue } from "../../catalog/definition.js";
import type { Results } from "../result.js";
export type Input = Record<string, JsonValue>;
export type Engine = "sql" | "steps" | "ladder";
export type Context = {
  results: Results;
  engine: Engine;
  groups?: ReadonlyMap<string, ReadonlySet<string>>;
  signal?: AbortSignal;
};
