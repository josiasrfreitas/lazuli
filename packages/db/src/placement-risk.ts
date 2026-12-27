import {
  lockStudents,
  placementRegistrations,
  placementRiskList,
  placementRisk,
} from "./registration-sync.js";
import { queryOf, type RegistrationDatabase } from "./registrations.js";

export { placementRisk, placementRiskList } from "./registration-sync.js";

/** One open risk; without an id, it is of the proposal, whose registration is not certain. */
export type ShownRisk = { id: string | null; start: string | null; end: string | null };

/** The risk the proposal keeps, if any, and then the ones of the registrations. */
export const shownRisks = (kept: boolean, listed: ShownRisk[]): ShownRisk[] => [
  ...(kept ? [{ id: null, start: null, end: null }] : []),
  ...listed,
];

/** Which of these proposals show an open risk of leaving, wherever it is kept. */
export async function placementsAtRisk(
  database: RegistrationDatabase,
  placementIds: string[],
): Promise<Set<string>> {
  if (placementIds.length === 0) return new Set();
  const rows = await queryOf(database)<{ id: string }>(
    `SELECT proposal.id FROM "SemesterPlacement" proposal
     WHERE proposal.id = ANY($1::uuid[]) AND ${placementRisk("proposal")}`,
    [placementIds],
  );
  return new Set(rows.map(({ id }) => id));
}

/** The proposal as the team sees it, with the risk read from the registrations. */
export async function withRisk<Row extends { id: string; exitRiskActive: boolean }>(
  database: RegistrationDatabase,
  rows: Row[],
): Promise<(Row & { risks: ShownRisk[] })[]> {
  if (rows.length === 0) return [];
  const listed = await queryOf(database)<{ id: string; risks: ShownRisk[] }>(
    `SELECT proposal.id, ${placementRiskList("proposal")} AS risks
     FROM "SemesterPlacement" proposal WHERE proposal.id = ANY($1::uuid[])`,
    [rows.map(({ id }) => id)],
  );
  const byId = new Map(listed.map((row) => [row.id, row.risks]));
  return rows.map((row) => {
    const risks = shownRisks(row.exitRiskActive, byId.get(row.id) ?? []);
    return { ...row, exitRiskActive: risks.length > 0, risks };
  });
}

/** Opens a risk on the registration, or on the proposal while there is none for certain. */
export async function openPlacementRisk(
  database: RegistrationDatabase,
  { id, studentId }: { id: string; studentId: string },
): Promise<void> {
  const query = queryOf(database);
  await lockStudents(query, [studentId]);
  const known = await placementsAtRisk(database, [id]);
  if (known.has(id)) return;
  const [found] = await query<{ ids: string[] | null }>(
    `SELECT ${placementRegistrations("proposal")}::text[] AS ids
     FROM "SemesterPlacement" proposal WHERE proposal.id = $1::uuid`,
    [id],
  );
  const [certain, other] = found?.ids ?? [];
  await (certain && !other
    ? query("UPDATE registrations SET risk = true WHERE id = $1::uuid", [certain])
    : query('UPDATE "SemesterPlacement" SET exit_risk_active = true WHERE id = $1::uuid', [id]));
}

/** Closes only the risks somebody saw on the proposal and named; null is the proposal's own. */
export async function closePlacementRisks(
  database: RegistrationDatabase,
  { id, studentId, risks }: { id: string; studentId: string; risks: ShownRisk["id"][] },
): Promise<void> {
  const query = queryOf(database);
  await lockStudents(query, [studentId]);
  await query("UPDATE registrations SET risk = false WHERE id = ANY($1::uuid[])", [
    risks.filter((risk) => risk !== null),
  ]);
  if (risks.includes(null))
    await query('UPDATE "SemesterPlacement" SET exit_risk_active = false WHERE id = $1::uuid', [
      id,
    ]);
}

/** A new proposal of the same student starts with the risk that was open in the previous one. */
export async function inheritPlacementRisk(
  database: RegistrationDatabase,
  { from, to, studentId }: { from: string; to: string; studentId: string },
): Promise<void> {
  const risky = await placementsAtRisk(database, [from]);
  if (risky.has(from)) await openPlacementRisk(database, { id: to, studentId });
}
