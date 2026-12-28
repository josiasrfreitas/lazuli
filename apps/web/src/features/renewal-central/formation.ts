import { reviewEffectiveDate, stageLabel } from "~/features/class-formation/model";
import {
  compactSchedule,
  dateOnly,
  type ClassPlan,
  type OrganizationBoard,
  type Placement,
} from "~/features/class-formation/shared";
import { pptTeacherLabel } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";
import type { PendingGroup } from "~/features/class-formation/model";

export type { PendingGroup } from "~/features/class-formation/model";
export type { ClassPlan, OrganizationBoard, Placement } from "~/features/class-formation/shared";
export type Lead = OrganizationBoard["waitingLeads"][number];

/** What the class setup knows of the semester: proposals, what blocks them, and waiting leads. */
export function useFormation(semesterId: string): OrganizationBoard | undefined {
  return trpc.semesterOrganization.detail.useQuery({ semesterId }, { enabled: semesterId !== "" })
    .data;
}

const planTitle = ({ scheduleType, stageCode, teacherName }: ClassPlan): string =>
  scheduleType === "PERSONALIZED" ? pptTeacherLabel(teacherName) : stageLabel(stageCode);
/** A class in one line, as its card says it. */
export const planText = (plan: ClassPlan): string =>
  [planTitle(plan), plan.slots.length > 0 ? compactSchedule(plan.slots) : copyPt.timetableToSet]
    .filter(Boolean)
    .join(", ");

const isOpen = (row: Placement): boolean => !row.publishedAt && !row.declinedAt;

/** Who waits for a class, by stage. Whatever filter the page has on. */
export function queueOf({ placements, waitingLeads }: OrganizationBoard): PendingGroup[] {
  const groups = new Map<string, PendingGroup>();
  const at = (stageId: string, stageCode: string): PendingGroup => {
    const group = groups.get(stageId) ?? { stageId, stageCode, rows: [], leads: [] };
    groups.set(stageId, group);
    return group;
  };
  for (const row of placements)
    if (isOpen(row) && !row.planId && row.stageId && row.stageCode)
      at(row.stageId, row.stageCode).rows.push(row);
  for (const lead of waitingLeads)
    if (!lead.allocationPlanId && lead.stageId && lead.stage)
      at(lead.stageId, lead.stage.internalCode).leads.push(lead);
  return [...groups.values()].toSorted((one, other) =>
    one.stageCode.localeCompare(other.stageCode, "pt-BR", { numeric: true }),
  );
}

/** Classes a lead could have a seat in: what they asked for, when they asked for something. */
export const servesLead = (lead: Lead, plan: ClassPlan): boolean =>
  plan.active &&
  (!lead.scheduleType || lead.scheduleType === plan.scheduleType) &&
  (!lead.format || lead.format === plan.format) &&
  (plan.scheduleType === "PERSONALIZED" || plan.sharedStageId === lead.stageId);

export const entryOf = (row: Placement, formation: OrganizationBoard): string =>
  reviewEffectiveDate(row, formation);

/** The server's reasons, as the school says them. */
const PLAIN = new Map<string, string>([
  ["Docente pendente na data de entrada", copyPt.renewalBlockTeacher],
  ["Estágio diferente do estágio da turma regular", copyPt.renewalBlockStage],
  ["Cadastro do aluno não está ativo", copyPt.renewalBlockInactive],
  ["Defina o estágio de destino", copyPt.renewalBlockNoStage],
  ["Entrada nova não pode substituir um vínculo vigente", copyPt.renewalBlockElsewhere],
  ["Percurso de origem mudou; revise a proposta", copyPt.renewalBlockSource],
  ["Continuidade deve preservar o estágio", copyPt.renewalBlockStage],
  ["Continuidade no mesmo estágio exige origem e destino PPT", copyPt.renewalBlockSameStage],
  ["Aprovação pedagógica pendente", copyPt.renewalBlockResult],
  ["Confirmação de repetência pendente", copyPt.renewalBlockRepeat],
  ["Avanço exige o próximo estágio da mesma trilha", copyPt.renewalBlockNext],
  ["Repetência deve manter o estágio", copyPt.renewalBlockKeep],
  ["Turma encerrada", copyPt.renewalBlockClosed],
  ["Sem contrato vigente", copyPt.renewalBlockContract],
  ["Contrato termina na primeira metade do período", copyPt.renewalBlockContractEnd],
  ["Material sem compra registrada", copyPt.renewalNoMaterial],
  ["Impedimento sinalizado pela equipe", copyPt.renewalBlockStaff],
  ["Escolha a nova turma para continuar.", copyPt.heAskedForAnotherClass],
  ["O plano ou a avaliação PPT mudou após a publicação", copyPt.renewalBlockChanged],
  ["A entrada programada mudou", copyPt.renewalBlockChanged],
]);
export const plainReason = (reason: string): string => PLAIN.get(reason) ?? reason;

export type Obstacle = {
  reason: string;
  /** Nobody when it is the class that lacks something, such as a teacher. */
  rows: Placement[];
  late: boolean;
};
export type Publication = {
  ready: Placement[];
  /** How many stay out of the publication. */
  held: number;
  obstacles: Obstacle[];
};

/** Who can be published in this class now, and what holds the others, reason by reason. */
export function publicationOf(
  plan: ClassPlan,
  { formation, today }: { formation: OrganizationBoard; today: string },
): Publication {
  const rows = formation.placements.filter((row) => row.planId === plan.id && isOpen(row));
  const obstacles = new Map<string, Obstacle>();
  const teacher = copyPt.renewalBlockTeacher;
  if (!plan.teacherReady) obstacles.set(teacher, { reason: teacher, rows: [], late: false });
  const ready: Placement[] = [];
  for (const row of rows) {
    const late = entryOf(row, formation) < today;
    const reasons = new Set(row.blockers.map((reason) => plainReason(reason)));
    if (late) reasons.add(copyPt.renewalBlockDate);
    if (reasons.size === 0) ready.push(row);
    reasons.delete(teacher);
    for (const reason of reasons) {
      const obstacle = obstacles.get(reason) ?? {
        reason,
        rows: [],
        late: reason === copyPt.renewalBlockDate,
      };
      obstacle.rows.push(row);
      obstacles.set(reason, obstacle);
    }
  }
  return {
    ready,
    held: rows.length - ready.length,
    obstacles: [...obstacles.values()].toSorted(
      (one, other) =>
        Number(other.rows.length === 0) - Number(one.rows.length === 0) ||
        other.rows.length - one.rows.length,
    ),
  };
}

/** Published and not in class yet: the publication can still be taken back. */
export const mayWithdraw = (
  row: Placement,
  { formation, today }: { formation: OrganizationBoard; today: string },
): boolean =>
  row.publishedAt !== null &&
  row.entryActionId !== null &&
  row.entryStatus === "SCHEDULED" &&
  entryOf(row, formation) > today;

/** Nobody entered yet, so the first day can still change. */
export const mayPostpone = (
  plan: ClassPlan,
  { formation, today }: { formation: OrganizationBoard; today: string },
): boolean =>
  dateOnly(formation.semester.endDate) > today &&
  !formation.placements.some(
    (row) =>
      row.planId === plan.id &&
      row.publishedAt &&
      (row.entryStatus !== "SCHEDULED" || entryOf(row, formation) <= today),
  );
