import {
  PERIODS_OF,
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

async function openRisks(database: RegistrationDatabase, id: string): Promise<ShownRisk["id"][]> {
  const [row] = await queryOf(database)<{ kept: boolean; listed: ShownRisk[] }>(
    `SELECT proposal.exit_risk_active AS kept, ${placementRiskList("proposal")} AS listed
     FROM "SemesterPlacement" proposal WHERE proposal.id = $1::uuid`,
    [id],
  );
  return row ? shownRisks(row.kept, row.listed).map((risk) => risk.id) : [];
}

/**
 * Opens a risk on the registration, or on the proposal while there is none for certain, and tells
 * which risks are meant. What is open already is enough, unless somebody is signalling it now.
 */
export async function openPlacementRisk(
  database: RegistrationDatabase,
  { id, studentId, isSignal }: { id: string; studentId: string; isSignal: boolean },
): Promise<ShownRisk["id"][]> {
  const query = queryOf(database);
  await lockStudents(query, [studentId]);
  const open = await openRisks(database, id);
  if (open.length > 0 && !isSignal) return open;
  const [found] = await query<{ ids: string[] | null }>(
    `SELECT ${placementRegistrations("proposal")}::text[] AS ids
     FROM "SemesterPlacement" proposal WHERE proposal.id = $1::uuid`,
    [id],
  );
  const [certain, other] = found?.ids ?? [];
  if (certain && !other) {
    await query("UPDATE registrations SET risk = true WHERE id = $1::uuid", [certain]);
    return [certain];
  }
  if (open.length === 1) return open;
  await query('UPDATE "SemesterPlacement" SET exit_risk_active = true WHERE id = $1::uuid', [id]);
  return [null];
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

/** The period of each of these registrations, for the history of the risks. */
export async function registrationPeriods(
  database: RegistrationDatabase,
  ids: string[],
): Promise<Map<string, ShownRisk>> {
  if (ids.length === 0) return new Map();
  const rows = await queryOf(database)<ShownRisk & { id: string }>(PERIODS_OF, [ids]);
  return new Map(rows.map((row) => [row.id, row]));
}

/** A new proposal of the same student starts with the risk that was open in the previous one. */
export async function inheritPlacementRisk(
  database: RegistrationDatabase,
  { from, to, studentId }: { from: string; to: string; studentId: string },
): Promise<void> {
  const risky = await placementsAtRisk(database, [from]);
  if (risky.has(from)) await openPlacementRisk(database, { id: to, studentId, isSignal: false });
}
