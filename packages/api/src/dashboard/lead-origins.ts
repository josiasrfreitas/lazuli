import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { leadSourceLabels } from "@lazuli/validators";

type LeadSource = keyof typeof leadSourceLabels;
const WINDOW_DAYS = 90;
const ISO_DATE_LENGTH = 10;

type Origin = { source: LeadSource | null; leads: number; enrolled: number };

/**
 * Who arrived in the last ninety days, today included, by origin, and how many of them hold an
 * enrollment. Counts requests as the list of Interessados does, whatever their status.
 */
export async function readLeadOrigins(
  db: TransactionClient,
  now: Date,
): Promise<{ from: string; through: string; origins: Origin[] }> {
  const through = saoPauloDateOnly(now);
  const start = new Date(through);
  start.setUTCDate(start.getUTCDate() - WINDOW_DAYS + 1);
  const from = start.toISOString().slice(0, ISO_DATE_LENGTH);
  const origins = await db.$queryRaw<Origin[]>`
    SELECT l.source::text AS source, count(*)::int AS leads, count(e.id)::int AS enrolled
    FROM "AdmissionCandidate" l
    LEFT JOIN "Enrollment" e ON e.id = l.enrollment_id AND e.deleted_at IS NULL
      AND e.entry_date <= ${through}::date AND e.exit_reason IS DISTINCT FROM 'CORRECTION'
    WHERE l.deleted_at IS NULL
      AND l.created_at >= (${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')
    GROUP BY l.source ORDER BY leads DESC, l.source NULLS LAST`;
  return { from, through, origins };
}
