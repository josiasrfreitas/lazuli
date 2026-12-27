import { queryOf } from "@lazuli/db/registrations";
import type { ShownRisk } from "@lazuli/db/placement-risk";
import type { Prisma, TransactionClient } from "@lazuli/db";

type RiskId = ShownRisk["id"];
type Event = {
  placementId: string;
  studentId: string;
  kind: "RISK" | "REVIEW";
  resolved: boolean;
  reason: Prisma.SemesterPlacementEventGetPayload<object>["riskReason"];
  narrative: string;
  /** The registrations it speaks of. Recorded before there was any, it speaks of the proposal. */
  about: RiskId[];
};
export type RiskStory = Pick<Event, "reason" | "narrative">;
type Shown = { id: string; studentId: string; risks: ShownRisk[] };
type Database = Pick<TransactionClient, "$queryRaw">;

/** Newest first. The revision that each record leaves says which risks it was about. */
const eventsOf = (database: Database, studentIds: string[]): Promise<Event[]> =>
  queryOf(database)<Event>(
    `SELECT event.placement_id AS "placementId", placement.student_id AS "studentId", event.kind,
       event.reassessment IS NOT DISTINCT FROM 'RESOLVED' AS resolved,
       event.risk_reason::text AS reason, event.narrative,
       coalesce(revision.about, '[null]'::jsonb) AS about
     FROM "SemesterPlacementEvent" event
     JOIN "SemesterPlacement" placement ON placement.id = event.placement_id
     LEFT JOIN LATERAL (SELECT version, snapshot->'risk'->'about' AS about
       FROM "SemesterPlacementRevision" WHERE placement_id = event.placement_id
         AND snapshot->'risk'->>'eventId' = event.id::text LIMIT 1) revision ON true
     WHERE placement.student_id = ANY($1::uuid[]) AND event.kind IN ('RISK', 'REVIEW')
     ORDER BY event.created_at DESC, revision.version DESC NULLS LAST, event.id DESC`,
    [studentIds],
  );

/** A risk that was of the proposal, or of a registration that gave place to the contract's. */
function movedEvent(events: Event[], exists: Set<string>): Event | undefined {
  const isMoved = (id: RiskId): boolean => id === null || !exists.has(id);
  const latest = events.filter(({ about }) => about.some((id) => isMoved(id)));
  const [last] = latest;
  if (!last || last.resolved) return undefined;
  const named = new Set(latest.filter(({ kind }) => kind === "RISK").flatMap(({ about }) => about));
  return [...named].filter((id) => isMoved(id)).length === 1
    ? latest.find(({ kind }) => kind === "RISK")
    : undefined;
}

/** Resolved and open again without a word: nobody said why. */
const openedBy = (own: Event[]): RiskStory | null =>
  own[0]?.resolved ? null : (own.find(({ kind }) => kind === "RISK") ?? null);

/**
 * Why each open risk was marked, in its own words. Nothing is borrowed from another risk: when
 * nobody can tell, there is no reason.
 */
function storyOf(
  events: Event[],
  { row, id, exists }: { row: Shown; id: RiskId; exists: Set<string> },
): RiskStory | null {
  const here = events.filter(({ placementId }) => placementId === row.id);
  // A registration is the same one in every proposal of the student.
  const own = (id === null ? here : events).filter(({ about }) => about.includes(id));
  if (own.length > 0) return openedBy(own);
  // What the proposal still keeps is told by its own records.
  if (row.risks.some((risk) => risk.id === null)) return null;
  const untold = row.risks.filter(
    (risk) => !events.some(({ about }) => risk.id !== null && about.includes(risk.id)),
  );
  return untold.length === 1 ? (movedEvent(here, exists) ?? null) : null;
}

export type ToldRisk = ShownRisk & RiskStory;
const UNTOLD: RiskStory = { reason: null, narrative: "" };

/** Which of the registrations these records speak of are still there. */
async function existing(database: Database, events: Event[]): Promise<Set<string>> {
  const about = [...new Set(events.flatMap((event) => event.about))].filter((id) => id !== null);
  if (about.length === 0) return new Set();
  const rows = await queryOf(database)<{ id: string }>(
    "SELECT id FROM registrations WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL",
    [about],
  );
  return new Set(rows.map(({ id }) => id));
}

/** What was said of a risk before it was resolved, for who undoes that. */
export async function storyBefore(
  database: Database,
  { row, id }: { row: Shown; id: string },
): Promise<RiskStory | null> {
  const events = await eventsOf(database, [row.studentId]);
  const before = events.filter(({ kind, about }) => kind === "RISK" || !about.includes(id));
  return storyOf(before, { row, id, exists: await existing(database, events) });
}

/** The same rows, with the reason of each open risk beside its period. */
export async function withStories<Row extends Shown>(
  database: Database,
  rows: Row[],
): Promise<(Row & { risks: ToldRisk[] })[]> {
  const students = [
    ...new Set(rows.flatMap((row) => (row.risks.length > 0 ? [row.studentId] : []))),
  ];
  const events = students.length > 0 ? await eventsOf(database, students) : [];
  const exists = await existing(database, events);
  const byStudent = new Map<string, Event[]>();
  for (const event of events) {
    const own = byStudent.get(event.studentId);
    if (own) own.push(event);
    else byStudent.set(event.studentId, [event]);
  }
  return rows.map((row) => ({
    ...row,
    risks: row.risks.map((risk) => {
      const story = storyOf(byStudent.get(row.studentId) ?? [], { row, id: risk.id, exists });
      const { reason, narrative } = story ?? UNTOLD;
      return { ...risk, reason, narrative };
    }),
  }));
}
