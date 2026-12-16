import type { Row } from "../result.js";

export const level = (key: string): boolean => /(?:^|_)(?:estagio|nivel)(?:_|$)/i.test(key);
export function displayGroups(rows: Row[], names: string[]): Row[] {
  const levels = names.filter((name) => level(name));
  if (levels.length === 0) return rows;
  return rows.map((row) => ({
    ...row,
    ...Object.fromEntries(
      levels
        .filter((field) => (row[field] ?? null) === null)
        .map((field) => [field, "sem nível informado"]),
    ),
  }));
}
