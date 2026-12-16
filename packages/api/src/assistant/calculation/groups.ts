import type { Row } from "../result.js";

export const level = (key: string) => /(?:^|_)(?:estagio|nivel)(?:_|$)/i.test(key);
export function displayGroups(rows: Row[], names: string[]) {
  const levels = names.filter(level);
  if (!levels.length) return rows;
  return rows.map((row) => ({
    ...row,
    ...Object.fromEntries(
      levels.filter((k) => row[k] == null).map((k) => [k, "sem nível informado"]),
    ),
  }));
}
