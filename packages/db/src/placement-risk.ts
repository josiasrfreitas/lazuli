import { lockStudents, placementRegistrations, placementRisk } from "./registration-sync.js";
import { queryOf, type RegistrationDatabase } from "./registrations.js";

export { placementRisk } from "./registration-sync.js";

/** Which of these proposals show an open risk of leaving, wherever it is kept. */
export async function placementsAtRisk(
  database: RegistrationDatabase,
  placementIds: string[],
): Promise<Set<string>> {
  if (placementIds.length === 0) return new Set();
  const rows = await queryOf(database)<{ id: string }>(
    `SELECT placement.id FROM "SemesterPlacement" placement
     WHERE placement.id = ANY($1::uuid[]) AND ${placementRisk("placement")}`,
    [placementIds],
  );
  return new Set(rows.map(({ id }) => id));
}

/** The proposal as the team sees it, with the risk read from the registration. */
export async function withRisk<Row extends { id: string; exitRiskActive: boolean }>(
  database: RegistrationDatabase,
  rows: Row[],
): Promise<Row[]> {
  const risky = await placementsAtRisk(
    database,
    rows.map(({ id }) => id),
  );
  return rows.map((row) => ({ ...row, exitRiskActive: risky.has(row.id) }));
}

/** Raises or closes the risk on the registration; on the proposal while there is none for certain. */
export async function savePlacementRisk(
  database: RegistrationDatabase,
  { id, studentId, active }: { id: string; studentId: string; active: boolean },
): Promise<void> {
  const query = queryOf(database);
  await lockStudents(query, [studentId]);
  const [found] = await query<{ ids: string[] | null }>(
    `SELECT ${placementRegistrations("placement")}::text[] AS ids
     FROM "SemesterPlacement" placement WHERE placement.id = $1::uuid`,
    [id],
  );
  const registrations = found?.ids ?? [];
  const certain = registrations.length === 1;
  if (!active || certain)
    await query("UPDATE registrations SET risk = $2::boolean WHERE id = ANY($1::uuid[])", [
      registrations,
      active,
    ]);
  // Every proposal of the same registration speaks of the same risk.
  await query(
    `UPDATE "SemesterPlacement" placement SET exit_risk_active = $3::boolean
     WHERE placement.id = $1::uuid OR (NOT $3::boolean AND placement.student_id = $4::uuid
       AND placement.exit_risk_active AND ${placementRegistrations("placement")} && $2::uuid[])`,
    [id, registrations, active && !certain, studentId],
  );
}

/** A new proposal of the same student starts with the risk that was open in the previous one. */
export async function inheritPlacementRisk(
  database: RegistrationDatabase,
  { from, to, studentId }: { from: string; to: string; studentId: string },
): Promise<void> {
  const risky = await placementsAtRisk(database, [from, to]);
  if (risky.has(from) && !risky.has(to))
    await savePlacementRisk(database, { id: to, studentId, active: true });
}
