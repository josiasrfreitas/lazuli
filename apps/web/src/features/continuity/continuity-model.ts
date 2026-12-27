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

function mayReceive(study: Study, { kind, room }: { kind: ContinuityKind; room: NextClass }) {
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

/**
 * The answer the screen opens with: what the formation already agreed, else the suggestion.
 * Nobody changes stage in the middle of a semester unless that was decided, so then it waits.
 */
export function initialAnswer(
  study: Study | undefined,
  classes: readonly NextClass[],
): ClassAnswer {
  if (!study) return { kind: "ADVANCE", key: NO_CLASS };
  const { proposal, decision } = study;
  const agreed = proposal && !proposal.declined ? proposal : null;
  if (agreed?.classKey) {
    const { classes: offered } = offeredClasses(study, { kind: agreed.kind, classes });
    if (offered.some((room) => room.key === agreed.classKey))
      return { kind: agreed.kind, key: agreed.classKey };
  }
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
  const running = contracts.filter((contract) => !contract.endsOn || contract.endsOn >= today);
  return {
    status,
    coveredUntil,
    lastEnd: latestEnd(contracts),
    renewedId: renewed?.id ?? null,
    renewable: renewed !== null || running.length === 0,
    materialId:
      running.find(
        (contract) =>
          (contract.startsOn ?? "") <= from && (!contract.endsOn || contract.endsOn >= from),
      )?.id ??
      running[0]?.id ??
      null,
  };
}

/** What is left to do, which is also what the way in is called. */
export type ContinuityStep = "RENEW" | "REGISTER" | "MOVE" | "REVIEW";

/** The class already recorded or agreed on for this study, if any. */
export function plannedClass(
  study: Study | undefined,
  classes: readonly NextClass[],
): { room: NextClass | null; settled: boolean } {
  const scheduled = study?.move?.scheduled ? study.move : null;
  const agreed = study?.proposal && !study.proposal.declined ? study.proposal : null;
  const key = scheduled?.classKey ?? agreed?.classKey ?? null;
  return {
    room: classes.find((item) => item.key === key) ?? null,
    settled: scheduled !== null || Boolean(agreed?.confirmed && agreed.classKey),
  };
}

export function continuityStep(data: Continuity, study: Study | undefined): ContinuityStep {
  const { room: planned, settled } = plannedClass(study, data.classes);
  const placed = settled || !study;
  const moving = placed ? "REVIEW" : "MOVE";
  if (!data.finance) return moving;
  if (data.finance.contracts.length === 0) return "REGISTER";
  // Without a class agreed on, the one the screen will suggest is what the contract has to cover.
  const suggested = initialAnswer(study, data.classes).key;
  const room = planned ?? data.classes.find((item) => item.key === suggested) ?? null;
  const scheduled = study?.move?.scheduled ? study.move : null;
  const { status, renewable } = contractSituation(data.finance.contracts, {
    today: data.today,
    from: scheduled?.effectiveDate ?? room?.opensOn ?? data.entry?.startsOn ?? data.today,
    through: room?.semesterEnd ?? data.entry?.semesterEnd ?? null,
  });
  return status === "COVERED" || !renewable ? moving : "RENEW";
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
