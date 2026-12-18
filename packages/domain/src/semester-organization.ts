export type SemesterEligibility = {
  semesterId: string;
  entryOn: string;
  studentActive: boolean;
  cohortAdvance?: boolean;
  changeTrack?: boolean;
  mode: "ENTRY" | "CONTINUE" | "ADVANCE" | "REPEAT";
  stage: { id: string; trackId: string } | null;
  source: {
    semesterId: string;
    active: boolean;
    stageId: string;
    trackId: string;
    nextStageId: string | null;
    scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
    decision: string | null;
    confirmed: boolean;
    /** Any non-deleted grade on the source stage assessment, whatever its date or completeness. */
    gradesRecorded: boolean;
  } | null;
  plan: {
    scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
    sharedStageId: string | null;
    teacherReady: boolean;
    active: boolean;
  } | null;
};

/** The same eligibility contract applies at publication and before a scheduled entry takes effect. */
export function semesterPlacementBlockers(input: SemesterEligibility): string[] {
  return [
    ...(input.studentActive ? [] : ["Cadastro do aluno não está ativo"]),
    ...planBlockers(input),
    ...(input.stage ? [] : ["Defina o estágio de destino"]),
    ...progressionBlockers(input),
  ];
}

function planBlockers(input: SemesterEligibility): string[] {
  const plan = input.plan;
  if (!plan) return ["Escolha uma turma planejada"];
  const blockers: string[] = [];
  if (!plan.teacherReady) blockers.push("Docente pendente na data de entrada");
  if (!plan.active) blockers.push("Turma de destino indisponível");
  if (plan.scheduleType !== "PERSONALIZED" && plan.sharedStageId !== input.stage?.id)
    blockers.push("Estágio diferente do estágio da turma regular");
  return blockers;
}

function progressionBlockers(input: SemesterEligibility): string[] {
  if (input.mode === "ENTRY")
    return input.source ? ["Entrada nova não pode substituir um vínculo vigente"] : [];
  const source = input.source;
  if (!source?.active) return ["Percurso de origem mudou; revise a proposta"];
  if (input.mode === "CONTINUE") return continuationBlockers(input, source);
  return academicDecisionBlockers(input, source);
}

type Source = NonNullable<SemesterEligibility["source"]>;

function continuationBlockers(input: SemesterEligibility, source: Source): string[] {
  const blockers: string[] = [];
  if (source.stageId !== input.stage?.id) blockers.push("Continuidade deve preservar o estágio");
  if (
    source.semesterId !== input.semesterId &&
    (source.scheduleType !== "PERSONALIZED" || input.plan?.scheduleType !== "PERSONALIZED")
  )
    blockers.push("Continuidade no mesmo estágio exige origem e destino PPT");
  return blockers;
}

function changesTrack(input: SemesterEligibility, source: Source): boolean {
  return Boolean(input.changeTrack && input.stage && input.stage.trackId !== source.trackId);
}
function academicDecisionBlockers(input: SemesterEligibility, source: Source): string[] {
  const blockers: string[] = [];
  const advancing = input.mode === "ADVANCE";
  if (!hasAcademicDecision(input, source))
    blockers.push(
      advancing ? "Aprovação pedagógica pendente" : "Confirmação de repetência pendente",
    );
  if (advancing && !changesTrack(input, source) && !isNextStage(input.stage, source))
    blockers.push("Avanço exige o próximo estágio da mesma trilha");
  if (input.mode === "REPEAT" && source.stageId !== input.stage?.id)
    blockers.push("Repetência deve manter o estágio");
  return blockers;
}

/**
 * Without any grade or decision for the source stage, the school has no academic evidence to
 * stop progression, so advancing or repeating is assumed instead of waiting for a decision that
 * cannot be confirmed. Attendance does not count: it never yields a decision.
 */
export function assumesContinuityWithoutRecords(input: SemesterEligibility): boolean {
  const source = input.source;
  return (
    (input.mode === "ADVANCE" || input.mode === "REPEAT") &&
    Boolean(source) &&
    !source?.decision &&
    !source?.gradesRecorded
  );
}

function hasAcademicDecision(input: SemesterEligibility, source: Source): boolean {
  const advancing = input.mode === "ADVANCE";
  if (assumesContinuityWithoutRecords(input)) return true;
  if (advancing && input.cohortAdvance && !source.decision) return true;
  return source.confirmed && source.decision === (advancing ? "APPROVED" : "REPEAT");
}

function isNextStage(stage: SemesterEligibility["stage"], source: Source): boolean {
  return stage?.trackId === source.trackId && stage.id === source.nextStageId;
}
