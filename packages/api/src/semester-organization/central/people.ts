import type { FormationAcademics } from "@lazuli/db/formation";
import type { ShownRisk } from "@lazuli/db/placement-risk";
import type { RenewalFinance } from "../../finance/index.js";
import { dateOnly } from "../data.js";
import type { Room } from "./rooms.js";
import { isLast, type Row } from "./placements.js";
import { riskSignals } from "./risk.js";
import type { Settings } from "./contracts.js";
type Entry = {
  state: "overdue" | "unknown" | "ready" | "dated" | "pending";
  enrollment: RenewalFinance["enrollment"] | null;
  material: RenewalFinance["material"] | null;
  signature: RenewalFinance["signature"] | null;
};
type Exit = {
  reasonCode: Row["exitReasonCode"];
  reason: string | null;
  lastDay: string | null;
  informedBy: string | null;
  pending: string | null;
  signed: boolean | null;
  at: Date;
};
type Academic = {
  grade: number | null;
  attendance: number | null;
  gradesIncomplete: boolean | null;
};
type Status = {
  exit: Exit | null;
  finishing: string | null;
  confirmation: { at: Date; by: string; byId: string | null } | null;
};
export type Person = Pick<
  Row,
  "id" | "version" | "studentId" | "stageId" | "trackId" | "publishedAt"
> &
  Status &
  Academic & {
    name: string;
    birthDate: string | null;
    stage: string | null;
    origin: string | null;
    roomId: string | null;
    exitFlow: "enrollment" | "formation" | "central";
    sourceClassId: string | null;
    lastStage: boolean | null;
    finance: RenewalFinance | null;
    financeGap: string | null;
    renewal: string | null;
    entry: Entry | null;
    gaps: string[];
    hold: string[];
    warn: string[];
    riskActive: boolean;
    /** Each with its period: resolving one says which. */
    risks: ShownRisk[];
    teamRisk: Row["caseEvents"][number]["riskReason"];
    noteCount: number;
  };
export function entryState(items: readonly (string | undefined)[]): Entry["state"] {
  if (items.includes("overdue")) return "overdue";
  if (items.some((item) => !item || item === "unknown")) return "unknown";
  if (items.every((item) => item === "paid" || item === "signed")) return "ready";
  if (items.every((item) => item === "paid" || item === "signed" || item === "dated"))
    return "dated";
  return "pending";
}

function entryFor(finance: RenewalFinance | null): Entry {
  return {
    state: entryState([
      finance?.enrollment.state,
      finance?.material.state,
      finance?.signature.state,
    ]),
    enrollment: finance?.enrollment ?? null,
    material: finance?.material ?? null,
    signature: finance?.signature ?? null,
  };
}
function confirmedBy(row: Row): Status["confirmation"] {
  return row.declinedAt || !row.confirmedAt || !row.confirmedBy
    ? null
    : { at: row.confirmedAt, by: row.confirmedBy.name, byId: row.confirmedById };
}
function proposalStatus(row: Row, last: boolean | null): Status {
  const finished = row.finishingDecision === "DONE" && !!row.declinedAt;
  let finishing: string | null = null;
  if (finished) finishing = "done";
  else if (last && row.finishingDecision !== "CHANGE_TRACK") finishing = "open";
  const exit =
    row.declinedAt && !finished
      ? {
          reason: row.declinedReason,
          reasonCode: row.exitReasonCode,
          lastDay: row.exitLastDay ? dateOnly(row.exitLastDay) : null,
          informedBy: row.exitInformedBy,
          pending: row.exitPending,
          signed: row.exitSigned,
          at: row.declinedAt,
        }
      : null;
  return { finishing, exit, confirmation: confirmedBy(row) };
}
function contractGap(authorized: boolean, finance: RenewalFinance | null): string | null {
  if (!authorized) return "Acesso financeiro restrito";
  if (!finance) return "Contrato não registrado";
  return finance.contractEnd ? null : "Fim do contrato não informado";
}
type Situation = Academic &
  Status & {
    last: boolean | null;
    current: boolean;
    recorded: Recorded;
    finance: RenewalFinance | null;
    financeGap: string | null;
    roomId: string | null;
    authorized: boolean;
    rooms: Room[];
  };
function renewalFor(
  row: Row,
  { finance, last, current, start }: Situation & { start: string },
): string | null {
  if (
    row.declinedAt ||
    row.finishingDecision ||
    !finance?.contractEnd ||
    finance.contractEnd >= start
  )
    return null;
  if (last) return "decision";
  return last === false && current ? "presumed" : "unrecorded";
}
function placementGaps(row: Row, { rooms, roomId }: Situation): string[] {
  const gaps: string[] = [];
  const [signal] = row.caseEvents;
  if (row.exitRiskActive && !signal?.riskReason && !signal?.narrative.trim())
    gaps.push("Motivo do risco não informado");
  if (!row.stageId) gaps.push("Estágio a definir");
  if (roomId) return gaps;
  if (!row.stageId) return [...gaps, "Defina o estágio antes da turma"];
  gaps.push(
    rooms.some((room) => room.stageId === row.stageId || room.scheduleType === "PERSONALIZED")
      ? "Sem turma"
      : "Falta criar a turma",
  );
  return gaps;
}
function financialGaps({ authorized, current, finance, financeGap }: Situation): string[] {
  if (!authorized) return [];
  const gaps = financeGap ? [financeGap] : [];
  if (!current) {
    if (!finance || finance.enrollment.state === "unknown")
      gaps.push("Taxa de matrícula sem informação");
    if (!finance || finance.material.state === "unknown") gaps.push("Material sem informação");
    if (finance?.signature.state !== "signed") gaps.push("Assinatura sem informação");
  }
  return gaps;
}
function exitGaps(exit: Exit): string[] {
  return !exit.lastDay || exit.pending === null || exit.signed === null
    ? ["Registro de saída incompleto"]
    : [];
}
/** What the school records in the app at all: a kind nobody has is not missing for one student. */
export type Recorded = { grades: boolean; attendance: boolean };
export function academicGaps(
  { grade, attendance }: Pick<Academic, "grade" | "attendance">,
  recorded: Recorded,
): string[] {
  return [
    ...(recorded.grades && grade === null ? ["Sem nota"] : []),
    ...(recorded.attendance && attendance === null ? ["Sem frequência"] : []),
  ];
}
function missingInfo(row: Row, info: Situation): string[] {
  const { exit, finishing, current, grade, attendance, last } = info;
  if (exit) return exitGaps(exit);
  if (finishing === "done") return [];
  const gaps = placementGaps(row, info);
  if (current) {
    gaps.push(...academicGaps({ grade, attendance }, info.recorded));
    if (last === null) gaps.push("Percurso não informado");
  }
  return [...gaps, ...financialGaps(info)];
}
type Resources = {
  rooms: Room[];
  lastByStage: Map<string, boolean>;
  members: Set<string>;
  recorded: Recorded;
  academic: Map<string, FormationAcademics>;
  financial: Map<string, RenewalFinance> | null;
  counts: Map<string | null, number>;
  today: string;
  start: string;
  limits: Settings["criteria"];
};
function academics(record: FormationAcademics | undefined): Academic {
  return {
    grade: record?.gradeAverage ?? null,
    attendance: record?.attendance ?? null,
    gradesIncomplete: record?.gradesIncomplete ?? null,
  };
}
function exitFlow(started: boolean, publishedAt: Date | null): Person["exitFlow"] {
  if (started) return "enrollment";
  return publishedAt ? "formation" : "central";
}
function proposalInfo(row: Row, resources: Resources): Omit<Situation, "roomId"> {
  const { lastByStage, members, academic, financial, rooms } = resources;
  const last = isLast(row, lastByStage);
  const current = !!row.sourceEnrollmentId || members.has(row.studentId);
  const scores = academics(academic.get(row.sourceProgressId ?? ""));
  const status = proposalStatus(row, last);
  const finance = financial?.get(row.studentId) ?? null;
  const authorized = financial !== null;
  const financeGap = contractGap(authorized, finance);
  return {
    ...scores,
    ...status,
    recorded: resources.recorded,
    last,
    current,
    finance,
    financeGap,
    authorized,
    rooms,
  };
}
function teamSignals(
  row: Row,
  info: Situation,
): Pick<Person, "riskActive" | "risks" | "teamRisk"> & {
  team: boolean;
  lateInstallment: boolean;
  materialOverdue: boolean;
} {
  const { finance } = info;
  return {
    riskActive: row.exitRiskActive,
    risks: row.risks,
    teamRisk: row.exitRiskActive ? (row.caseEvents[0]?.riskReason ?? null) : null,
    team: row.exitRiskActive || row.continuity === "LEAVING",
    lateInstallment: finance?.lateInstallment === true,
    materialOverdue: finance?.material.state === "overdue",
  };
}
function identity(
  row: Row,
): Pick<
  Person,
  | "id"
  | "version"
  | "studentId"
  | "name"
  | "birthDate"
  | "stageId"
  | "stage"
  | "trackId"
  | "sourceClassId"
  | "publishedAt"
> {
  return {
    id: row.id,
    version: row.version,
    studentId: row.studentId,
    name: row.student.fullName,
    birthDate: row.student.birthDate && dateOnly(row.student.birthDate),
    stageId: row.stageId,
    stage: row.stage?.name ?? null,
    trackId: row.trackId,
    sourceClassId: row.sourceEnrollment?.classId ?? null,
    publishedAt: row.publishedAt,
  };
}
export function peopleFor(rows: Row[], resources: Resources): Person[] {
  const { rooms, counts, today, start, limits } = resources;
  const origins = new Map(rooms.map((row) => [row.sourceClassId, row.id]));
  const byId = new Map(rooms.map((row) => [row.id, row]));
  return rows.map((row): Person => {
    const room = row.planId ? byId.get(row.planId) : null;
    const origin = row.sourceEnrollment?.classId
      ? (origins.get(row.sourceEnrollment.classId) ?? null)
      : null;
    const roomId = room?.id ?? null;
    const info = { ...proposalInfo(row, resources), roomId, start };
    const {
      grade,
      attendance,
      gradesIncomplete,
      finance,
      financeGap,
      current,
      last,
      exit,
      finishing,
      confirmation,
    } = info;
    const { riskActive, risks, teamRisk, ...signals } = teamSignals(row, info);
    return {
      ...identity(row),
      origin,
      roomId,
      exitFlow: exitFlow(start <= today, row.publishedAt),
      grade,
      attendance,
      gradesIncomplete,
      finance,
      financeGap,
      lastStage: last,
      exit,
      finishing,
      confirmation,
      renewal: renewalFor(row, info),
      entry: current ? null : entryFor(finance),
      gaps: missingInfo(row, info),
      riskActive,
      risks,
      teamRisk,
      ...riskSignals({ ...signals, current, grade, attendance }, limits),
      noteCount: counts.get(row.studentId) ?? 0,
    };
  });
}
