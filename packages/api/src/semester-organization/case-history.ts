import { registrationPeriods, type ShownRisk } from "@lazuli/db/placement-risk";
import { visibleNotes } from "../notes/scope.js";
import type { Prisma } from "@lazuli/db";
import { z } from "@lazuli/validators";
import type { OrganizationContext } from "./data.js";

const snapshot = z.object({
  continuity: z.string().optional(),
  continuityReason: z.string().nullish(),
  attentionNote: z.string().nullish(),
  exitRiskActive: z.boolean().optional(),
  classClosurePending: z.boolean().optional(),
  planId: z.string().nullish(),
  finishingDecision: z.string().nullish(),
  mode: z.enum(["ENTRY", "CONTINUE", "ADVANCE", "REPEAT"]).optional(),
  notes: z.string().nullish(),
  risk: z
    .object({ eventId: z.string().uuid(), about: z.array(z.string().uuid().nullable()) })
    .optional(),
});

type HistoryEvent = Omit<
  Prisma.SemesterPlacementEventGetPayload<object>,
  "recordedById" | "placementId" | "narrative"
> & {
  recordedBy: { name: string } | null;
  narrative: string | null;
  /** The risks a signal or a review speaks of, with their periods. */
  risks: ShownRisk[];
  /** What the revision left on the proposal; null for what the team wrote about the case. */
  proposal: {
    /** Being in the proposal is not being in a class yet. */
    placed: boolean;
    changeTrack: boolean;
    mode: "ENTRY" | "CONTINUE" | "ADVANCE" | "REPEAT" | null;
    notes: string | null;
  } | null;
};
type Description = [kind: string, narrative: string | null];
type SignalState = z.infer<typeof snapshot>;
type SignalTransition = { previous: SignalState; current: SignalState };
function blockChanges(previous: SignalState, current: SignalState): [string, string][] {
  const changes: [string, string][] = [];
  if (current.attentionNote && current.attentionNote !== previous.attentionNote)
    changes.push(["BLOCK", current.attentionNote]);
  if (!current.attentionNote && previous.attentionNote)
    changes.push(["UNBLOCK", "Sinalização retirada pela equipe."]);
  return changes;
}

function continuityChanges({ previous, current }: SignalTransition): [string, string][] {
  const changes: [string, string][] = [];
  const changed =
    previous.continuity !== current.continuity ||
    current.continuityReason !== previous.continuityReason;
  if (current.continuity === "LEAVING" && changed)
    changes.push(["RISK", current.continuityReason || "Sinalização registrada na proposta."]);
  if (current.continuity === "CHANGE" && current.continuityReason && changed)
    changes.push(["CHANGE_REQUEST", current.continuityReason]);
  changes.push(...blockChanges(previous, current));
  if (withdrawnRisk(previous, current))
    changes.push(["NOTE", "A equipe retirou a sinalização anterior de possível saída."]);
  return changes;
}

function withdrawnRisk(previous: SignalState, current: SignalState): boolean {
  return (
    previous.continuity === "LEAVING" && current.continuity !== "LEAVING" && !current.exitRiskActive
  );
}

function revisionDescriptions(
  item: { action: string; reason: string | null },
  transition: SignalTransition,
): Description[] {
  const { previous, current } = transition;
  if (
    item.action === "REVISED" &&
    previous.classClosurePending &&
    current.classClosurePending === false &&
    current.planId
  )
    return [["CLASS_REASSIGNED", "A equipe definiu uma nova turma para o vínculo."]];
  if (item.action === "CLASS_DISSOLVED")
    return [["CLASS_DISSOLVED", item.reason ?? "A turma foi encerrada."]];
  if (item.action === "CONTINUITY" && !changesTrack(item.action, current)) {
    const changes = continuityChanges(transition);
    if (changes.length > 0) return changes;
  }
  return [[item.action, item.reason]];
}

const changesTrack = (action: string, state: SignalState): boolean =>
  action === "CENTRAL_changeTrack" ||
  (action === "CONTINUITY" && state.finishingDecision === "CHANGE_TRACK");

/** A revision has none of what the team writes about a case. */
const NOTHING_RECORDED = {
  noteId: null,
  noteVersion: null,
  healthScore: null,
  riskReason: null,
  verbalReport: null,
  outcome: null,
  nextOwner: null,
  reassessment: null,
  renegotiationId: null,
  renewalId: null,
  risks: [],
};

/** By record, the registrations it speaks of; one that gave place to another has no period. */
async function risksOf(
  { database }: OrganizationContext,
  revisions: { snapshot: Prisma.JsonValue }[],
): Promise<Map<string, ShownRisk[]>> {
  const records = revisions.flatMap((item) => snapshot.safeParse(item.snapshot).data?.risk ?? []);
  const ids = [...new Set(records.flatMap(({ about }) => about))].filter((id) => id !== null);
  const periods = await registrationPeriods(database, ids);
  return new Map(
    records.map(({ eventId, about }) => [
      eventId,
      about.flatMap((id) => (id === null ? [] : (periods.get(id) ?? []))),
    ]),
  );
}

/**
 * Everything that happened to a proposal, newest first, once each. What the team records about a
 * case also leaves a revision of the same kind; there the record speaks, with its own words.
 */
export async function caseHistory(
  context: OrganizationContext,
  id: string,
): Promise<HistoryEvent[]> {
  const row = await context.database.semesterPlacement.findFirstOrThrow({
    where: { id, deletedAt: null },
    select: {
      caseEvents: {
        include: { recordedBy: { select: { name: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      },
      revisions: {
        where: { deletedAt: null },
        select: {
          id: true,
          action: true,
          reason: true,
          createdAt: true,
          snapshot: true,
          recordedBy: { select: { name: true } },
        },
        orderBy: { version: "asc" },
      },
    },
  });
  const fromRevisions: HistoryEvent[] = [];
  let previous: z.infer<typeof snapshot> = {};
  const recorded = new Set<string>(row.caseEvents.map((event) => event.kind));
  for (const item of row.revisions) {
    const current = snapshot.safeParse(item.snapshot).data ?? {};
    const descriptions = recorded.has(item.action)
      ? []
      : revisionDescriptions(item, { previous, current });
    for (const [kind, narrative] of descriptions)
      fromRevisions.push({
        ...NOTHING_RECORDED,
        id: item.id + kind,
        createdAt: item.createdAt,
        recordedBy: item.recordedBy,
        kind,
        narrative,
        proposal: {
          placed: Boolean(current.planId),
          changeTrack: changesTrack(item.action, current),
          mode: current.mode ?? null,
          notes: current.notes ?? null,
        },
      });
    previous = current;
  }
  const ids = row.caseEvents.flatMap((event) => (event.noteId ? [event.noteId] : []));
  const notes =
    ids.length > 0
      ? await context.database.note.findMany({
          where: { ...visibleNotes(context.staffUser), id: { in: ids } },
          select: { id: true },
        })
      : [];
  const visible = new Set(notes.map((note) => note.id));
  const about = await risksOf(context, row.revisions);
  const events = row.caseEvents.map((event) => ({
    ...event,
    risks: about.get(event.id) ?? [],
    ...(event.noteId && visible.has(event.noteId) ? {} : { noteId: null, noteVersion: null }),
    proposal: null,
  }));
  return [...events, ...fromRevisions.toReversed()].toSorted(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  );
}
