import { createHash } from "node:crypto";

/**
 * Starts a query whose plan the connection keeps after the first time. Only for one that takes
 * longer to plan than to run and whose text never varies: each text stays in the database's memory
 * for as long as the connection lives.
 */
export const KEEP_PLAN = "/* keep plan */";

/** The name PostgreSQL keeps the plan by; empty for every other query, which is planned each time. */
export function keptPlanName({ sql }: { sql: string }): string {
  if (!sql.trimStart().startsWith(KEEP_PLAN)) return "";
  return `kept_${createHash("sha256").update(sql).digest("base64url")}`;
}
