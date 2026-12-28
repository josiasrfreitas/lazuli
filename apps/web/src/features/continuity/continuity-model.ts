import type { RouterOutputs } from "@lazuli/api";
import {
  continuityStageId,
  contractCoverageEnd,
  formationContractStatus,
  rankContinuityClasses,
  type ContinuityKind,
  type FormationContractStatus,
} from "@lazuli/domain";
import { STUDENT_STATUS_LABELS, type ContinuityMoveInput } from "@lazuli/validators";

export type Continuity = RouterOutputs["continuity"]["read"];
export type Study = Continuity["studies"][number];
export type NextClass = Continuity["classes"][number];
type Contracts = NonNullable<Continuity["finance"]>["contracts"];

/** The answer of someone who has no class to go to yet. */
export const NO_CLASS = "";

export type OfferedClasses = { suggested: NextClass | null; classes: NextClass[] };

/** A personalized class follows each student's stage, so the same class receives the next one. */
export const sameClass = (study: Study, room: NextClass): boolean =>
  room.classId === study.origin.classId;

/** The situation this change ends, as entering a class makes the student active again. */
export function returningStatus(
  { status }: Continuity["student"],
  { study, room }: { study: Study | undefined; room: NextClass | null },
): string | null {
  if (status === "ACTIVE" || status === "INTAKE") return null;
  // A class still being planned has nobody in it yet, and a new stage alone is not an entry.
  if (!study || !room?.classId || sameClass(study, room)) return null;
  return STUDENT_STATUS_LABELS[status];
}

function mayReceive(
  study: Study,
  { kind, room }: { kind: ContinuityKind; room: NextClass },
): boolean {
  if (room.scheduleType === "PERSONALIZED") {
    if (sameClass(study, room) && kind === "TRANSFER") return false;
    return continuityStageId(study.origin, kind) !== null;
  }
  if (sameClass(study, room) || !room.stageId) return false;
  if (kind === "ADVANCE") return room.stageId !== study.origin.stageId;
  return kind === "TRANSFER" || room.stageId === study.origin.stageId;
}

/** Every class this way of going on accepts, the most like the student's week first. */
export function offeredClasses(
  study: Study | undefined,
  { kind, classes }: { kind: ContinuityKind; classes: readonly NextClass[] },
): OfferedClasses {
  if (!study) return { suggested: null, classes: [] };
  return rankContinuityClasses(
    { origin: study.origin, kind },
    classes.filter((room) => mayReceive(study, { kind, room })),
  );
}

export type ClassAnswer = { kind: ContinuityKind; key: string };

type Proposal = NonNullable<Study["proposal"]>;
type ScheduledMove = NonNullable<Study["move"]>;

/** The class the formation proposes, unless the student already turned it down. */
export function openProposal(study: Study | undefined): Proposal | null {
  const proposal = study?.proposal ?? null;
  return proposal?.declined ? null : proposal;
}

/** The change of class already recorded and still to come. */
export function scheduledMove(study: Study | undefined): ScheduledMove | null {
  const move = study?.move ?? null;
  return move?.scheduled ? move : null;
}

function agreedAnswer(study: Study, classes: readonly NextClass[]): ClassAnswer | null {
  const agreed = openProposal(study);
  if (!agreed?.classKey) return null;
  const { classes: offered } = offeredClasses(study, { kind: agreed.kind, classes });
  return offered.some((room) => room.key === agreed.classKey)
    ? { kind: agreed.kind, key: agreed.classKey }
    : null;
}

/** The answer for who came to do one thing. */
export function askedAnswer(
  study: Study | undefined,
  { kind, classes }: { kind: ContinuityKind; classes: readonly NextClass[] },
): ClassAnswer {
  const agreed = study?.proposal?.confirmed ? agreedAnswer(study, classes) : null;
  // A class nobody agreed on is not suggested to who came to change it.
  return agreed?.kind === kind ? agreed : { kind, key: NO_CLASS };
}

/**
 * The answer the screen opens with: what the formation already agreed, else the suggestion.
 * Nobody changes stage in the middle of a semester unless that was decided, so then it waits.
 */
export function initialAnswer(
  study: Study | undefined,
  classes: readonly NextClass[],
): ClassAnswer {
  if (!study) return { kind: "ADVANCE", key: NO_CLASS };
  const agreed = agreedAnswer(study, classes);
  if (agreed) return agreed;
  const { decision } = study;
  const kind = decision === "REPEAT" ? "REPEAT" : "ADVANCE";
  const { suggested } = offeredClasses(study, { kind, classes });
  const timely =
    suggested && (suggested.semesterStart > study.origin.semesterStart || decision !== null);
  return { kind, key: timely ? suggested.key : NO_CLASS };
}

/** The stage whose book comes next, for the class chosen. */
export function targetStageId(
  study: Study | undefined,
  {
    kind,
    room,
    entry,
  }: { kind: ContinuityKind; room: NextClass | null; entry?: Continuity["entry"] },
): string | null {
  if (!study) return entry?.stageId ?? null;
  if (study.move?.scheduled) return study.move.stageId;
  if (!room) return study.origin.nextStageId;
  return room.scheduleType === "PERSONALIZED"
    ? continuityStageId(study.origin, kind)
    : room.stageId;
}

export type ContractSituation = {
  status: FormationContractStatus;
  /** Last day covered without a gap from the entry on. */
  coveredUntil: string | null;
  lastEnd: string | null;
  /** The contract this renewal follows; null starts from the school's terms. */
  renewedId: string | null;
  /** False when the contract was already renewed: there is nothing to agree on again. */
  renewable: boolean;
  /** The contract that receives books when it is not being renewed. */
  materialId: string | null;
};

const latestEnd = (contracts: Contracts): string | null =>
  contracts
    .flatMap((contract) => contract.endsOn ?? [])
    .toSorted()
    .at(-1) ?? null;

const reaches = ({ endsOn }: Contracts[number], day: string): boolean => !endsOn || endsOn >= day;

/** The contract in force that day, else the first one running. */
function contractOn(running: Contracts, day: string): Contracts[number] | undefined {
  return (
    running.find((contract) => (contract.startsOn ?? "") <= day && reaches(contract, day)) ??
    running[0]
  );
}

/** What the student's contracts cover from the day the next class starts. */
export function contractSituation(
  contracts: Contracts,
  {
    today,
    from,
    through,
    preferredId,
  }: {
    today: string;
    from: string;
    through: string | null;
    preferredId?: string | null | undefined;
  },
): ContractSituation {
  const coveredUntil = contractCoverageEnd(contracts, from);
  const status = through ? formationContractStatus(coveredUntil, { from, through }) : "EARLY_END";
  const renewable = contracts.filter((contract) => contract.renewable);
  const renewed = renewable.find((contract) => contract.id === preferredId) ?? renewable[0] ?? null;
  const running = contracts.filter((contract) => reaches(contract, today));
  return {
    status,
    coveredUntil,
    lastEnd: latestEnd(contracts),
    renewedId: renewed?.id ?? null,
    renewable: renewed !== null || running.length === 0,
    materialId: contractOn(running, from)?.id ?? null,
  };
}

/** What is left to do, which is also what the way in is called. */
export type ContinuityStep = "RENEW" | "REGISTER" | "MOVE" | "REVIEW";

/** The class already recorded or agreed on for this study, if any. */
export function plannedClass(
  study: Study | undefined,
  classes: readonly NextClass[],
): { room: NextClass | null; settled: boolean } {
  const scheduled = scheduledMove(study);
  const agreed = openProposal(study);
  const key = scheduled?.classKey ?? agreed?.classKey;
  return {
    room: classes.find((item) => item.key === key) ?? null,
    settled: scheduled !== null || Boolean(agreed?.confirmed && agreed.classKey),
  };
}

/** The class already decided or, without one, the one the screen will suggest. */
export function nextClass(data: Continuity, study: Study | undefined): NextClass | null {
  const { room } = plannedClass(study, data.classes);
  const suggested = initialAnswer(study, data.classes).key;
  return room ?? data.classes.find((item) => item.key === suggested) ?? null;
}

export function continuityStep(data: Continuity, study: Study | undefined): ContinuityStep {
  const { settled } = plannedClass(study, data.classes);
  const moving = settled || !study ? "REVIEW" : "MOVE";
  if (!data.finance) return moving;
  if (data.finance.contracts.length === 0) return "REGISTER";
  // The contract has to cover the next class, agreed on or only suggested.
  const room = nextClass(data, study);
  const { status, renewable } = contractSituation(data.finance.contracts, {
    today: data.today,
    ...periodToCover(data, { study, room }),
  });
  return status === "COVERED" || !renewable ? moving : "RENEW";
}

/** From the day the next class starts to the end of its semester. */
function periodToCover(
  { entry, today }: Continuity,
  { study, room }: { study: Study | undefined; room: NextClass | null },
): { from: string; through: string | null } {
  const starts = [scheduledMove(study)?.effectiveDate, room?.opensOn, entry?.startsOn];
  return {
    from: starts.find((day) => day !== undefined) ?? today,
    through: room?.semesterEnd ?? entry?.semesterEnd ?? null,
  };
}

/** What is sent about the class, or nothing when it stays for later. */
export function moveInput(
  study: Study | undefined,
  { kind, room, date }: { kind: ContinuityKind; room: NextClass | null; date: string },
): ContinuityMoveInput | undefined {
  if (!study || !room || study.move?.scheduled) return undefined;
  return {
    sourceProgressId: study.progressId,
    kind,
    target: room.classId ? { classId: room.classId } : { planId: room.planId ?? room.key },
    effectiveDate: date,
  };
}
