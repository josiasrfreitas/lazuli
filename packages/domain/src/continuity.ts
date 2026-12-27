/**
 * How one enrolled student goes on: up a stage, once more in the same one, or only to another
 * class. The kind is what the history keeps; changing class is not finishing a stage.
 */
export const CONTINUITY_KINDS = ["ADVANCE", "REPEAT", "TRANSFER"] as const;
export type ContinuityKind = (typeof CONTINUITY_KINDS)[number];

/** Why the progress ended. The enrollment itself always leaves the class as a transfer. */
export const continuityProgressEnd = {
  ADVANCE: "ADVANCED",
  REPEAT: "COMPLETED",
  TRANSFER: "TRANSFERRED",
} as const satisfies Record<ContinuityKind, string>;

export type ContinuityProgressEnd = (typeof continuityProgressEnd)[ContinuityKind];

/** The same decision as a proposal of the semester records it. */
export const continuityPlacementMode = {
  ADVANCE: "ADVANCE",
  REPEAT: "REPEAT",
  TRANSFER: "CONTINUE",
} as const satisfies Record<ContinuityKind, string>;

/** What a published proposal does to the stage being left. */
export function placementProgressEnd(
  mode: "ENTRY" | "CONTINUE" | "ADVANCE" | "REPEAT",
): ContinuityProgressEnd {
  if (mode === "ADVANCE") return continuityProgressEnd.ADVANCE;
  return mode === "REPEAT" ? continuityProgressEnd.REPEAT : continuityProgressEnd.TRANSFER;
}

/** What the formation keeps as proof of a publication, in the shape the database stores it. */
type StoredEvidence =
  | string
  | number
  | boolean
  | null
  | StoredEvidence[]
  | { [key: string]: StoredEvidence | undefined };

/**
 * A move decided with the student. The formation shows its own signals on it and never takes it
 * back to review for them.
 */
export function decidedIndividually(evidence: StoredEvidence): boolean {
  return (
    typeof evidence === "object" &&
    evidence !== null &&
    "individualMove" in evidence &&
    evidence.individualMove === true
  );
}

type Slot = { weekday: string; startTime: string; endTime: string };
type ClassTraits = {
  scheduleType: string;
  format: string;
  teacherId: string | null;
  slots: readonly Slot[];
};
export type ContinuityOrigin = ClassTraits & {
  classId: string;
  semesterStart: string;
  stageId: string;
  nextStageId: string | null;
};
export type ContinuityCandidate = ClassTraits & {
  /** A class of the semester, or only its plan while the formation has not opened it. */
  key: string;
  classId: string | null;
  /** The class this one continues. */
  previousClassId: string | null;
  semesterStart: string;
  /** Personalized classes have no stage of their own. */
  stageId: string | null;
  full: boolean;
};

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;

function minutes(time: string): number {
  const [hours = 0, rest = 0] = time.split(":").map(Number);
  return hours * MINUTES_PER_HOUR + rest;
}

function timeDistance(origin: readonly Slot[], candidate: readonly Slot[]): number {
  const first = origin[0];
  const other = candidate[0];
  return first && other
    ? Math.abs(minutes(first.startTime) - minutes(other.startTime))
    : MINUTES_PER_DAY;
}

/** Days of the student's week this class does not keep. */
function changedDays(origin: readonly Slot[], candidate: readonly Slot[]): number {
  const days = new Set(candidate.map((slot) => slot.weekday));
  return new Set(origin.filter((slot) => !days.has(slot.weekday)).map((slot) => slot.weekday)).size;
}

/** The stage the student studies next, or null at the end of the track. */
export function continuityStageId(
  origin: Pick<ContinuityOrigin, "stageId" | "nextStageId">,
  kind: ContinuityKind,
): string | null {
  return kind === "ADVANCE" ? origin.nextStageId : origin.stageId;
}

/** Whether the class teaches what the student needs next; any other stays available by choice. */
export function continuityFits(
  { origin, kind }: { origin: ContinuityOrigin; kind: ContinuityKind },
  candidate: ContinuityCandidate,
): boolean {
  const stageId = continuityStageId(origin, kind);
  if (!stageId) return false;
  return candidate.scheduleType === "PERSONALIZED"
    ? origin.scheduleType === "PERSONALIZED"
    : candidate.stageId === stageId;
}

/** Most like the student's week first: own class, same days, time, teacher and format. */
function likeness(origin: ContinuityOrigin, candidate: ContinuityCandidate): number[] {
  return [
    candidate.previousClassId === origin.classId ? 0 : 1,
    candidate.scheduleType === origin.scheduleType ? 0 : 1,
    changedDays(origin.slots, candidate.slots),
    timeDistance(origin.slots, candidate.slots),
    candidate.teacherId === origin.teacherId ? 0 : 1,
    candidate.format === origin.format ? 0 : 1,
  ];
}

/** Moving up or repeating starts in a later semester; a change of class stays in this one. */
function semesterRank(
  { origin, kind }: { origin: ContinuityOrigin; kind: ContinuityKind },
  candidate: ContinuityCandidate,
): number {
  const later = candidate.semesterStart > origin.semesterStart;
  return later === (kind !== "TRANSFER") ? 0 : 1;
}

/** Orders every class offered. The first one that fits is the suggestion. */
export function rankContinuityClasses<T extends ContinuityCandidate>(
  scope: { origin: ContinuityOrigin; kind: ContinuityKind },
  candidates: readonly T[],
): { suggested: T | null; classes: T[] } {
  const ranked = candidates
    .map((candidate) => ({
      candidate,
      order: [
        continuityFits(scope, candidate) ? 0 : 1,
        semesterRank(scope, candidate),
        candidate.full ? 1 : 0,
        ...likeness(scope.origin, candidate),
      ],
    }))
    .toSorted((left, right) => {
      const position = left.order.findIndex((value, index) => value !== right.order[index]);
      return position === -1
        ? left.candidate.semesterStart.localeCompare(right.candidate.semesterStart) ||
            left.candidate.key.localeCompare(right.candidate.key)
        : left.order[position]! - right.order[position]!;
    })
    .map(({ candidate }) => candidate);
  const first = ranked[0];
  return {
    suggested: first && continuityFits(scope, first) ? first : null,
    classes: ranked,
  };
}
