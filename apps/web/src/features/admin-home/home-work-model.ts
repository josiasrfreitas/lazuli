import type { HomeData, HomeGroup, HomeItem } from "./home-parts";

// Independent queues. The same student may need a class and a contract.
const PEDAGOGICAL_KINDS: HomeGroup["kind"][] = [
  "health",
  "occurrences",
  "coverage",
  "planning",
  "semester",
  "nextClass",
  "lessons",
  "appointments",
  "placement",
  "students",
  "allocation",
];
export const WORKSTREAMS = [
  {
    title: "Conduzir as aulas",
    kinds: ["coverage", "planning", "lessons", "appointments", "occurrences"],
  },
  { title: "Preparar a entrada em turma", kinds: ["placement", "students", "allocation"] },
  { title: "Organizar a continuidade", kinds: ["nextClass", "semester"] },
] as const;
export const WORK_COPY: Record<
  HomeGroup["kind"],
  { action: string; outcome: string; scope: string }
> = {
  documents: {
    action: "Conferir documentos",
    outcome: "Confira os documentos pendentes dos alunos.",
    scope: "Documentos aguardando conferência",
  },
  health: {
    action: "Ver alunos",
    outcome: "Acompanhe o score e a recuperação do aluno.",
    scope: "Score abaixo de 70 ou em observação por sete dias",
  },
  occurrences: {
    action: "Acompanhar ocorrências",
    outcome: "Dê andamento às ocorrências e registre a conclusão.",
    scope: "Ocorrências abertas ou em acompanhamento",
  },
  coverage: {
    action: "Ver turmas",
    outcome: "Defina outro docente para cada turma afetada pela saída.",
    scope: "Saídas de docentes com turmas a reatribuir",
  },
  planning: {
    action: "Ver planejamento",
    outcome: "Revise o planejamento da turma ou importe a programação do estágio.",
    scope: "Turmas com itens fora do período letivo e estágios sem programação",
  },
  lessons: {
    action: "Conferir registros de aula",
    outcome: "Confira presença e conteúdo e acompanhe a conclusão com os docentes responsáveis.",
    scope: "Aulas encerradas nos últimos 7 dias",
  },
  appointments: {
    action: "Registrar atendimentos",
    outcome: "Registre o resultado dos encontros para atualizar o acompanhamento individual.",
    scope: "Atendimentos encerrados nos últimos 7 dias",
  },
  placement: {
    action: "Corrigir nivelamentos",
    outcome: "A correção define o estágio para encontrar uma turma compatível.",
    scope: "Provas recebidas sem estágio definido",
  },
  students: {
    action: "Definir turmas",
    outcome: "Confira o estágio e a turma para cada aluno seguir os estudos.",
    scope: "Alunos sem turma neste período",
  },
  allocation: {
    action: "Encontrar uma turma",
    outcome: "Confira o estágio e a turma de quem aguarda uma turma.",
    scope: "Interessados com pedido de turma pendente",
  },
  semester: {
    action: "Confirmar entradas em turma",
    outcome: "Confira as turmas propostas e confirme a entrada dos alunos.",
    scope: "Entradas em turma ainda não confirmadas",
  },
  nextClass: {
    action: "Escolher turmas",
    outcome: "Escolha a turma do próximo semestre para cada aluno indicado.",
    scope: "Indicados para o próximo semestre sem turma escolhida",
  },
  contracts: {
    action: "Preparar contratos",
    outcome: "Alunos sem primeiro contrato.",
    scope: "Primeiros contratos",
  },
  materials: {
    action: "Conferir material",
    outcome: "Registrar a aquisição do próximo livro.",
    scope: "Estágios nos últimos 60 dias ou já encerrados",
  },
  renewals: {
    action: "Conferir rematrículas",
    outcome: "Conversar sobre a continuidade do contrato.",
    scope: "Terminam nos próximos 60 dias",
  },
};
export type WorkPriority = {
  group: HomeGroup;
  rank: number;
  tone: "neutral" | "warning" | "destructive";
  state:
    | "ongoing"
    | "today"
    | "date-passed"
    | "soon"
    | "waiting"
    | "record"
    | "scheduled"
    | "organize"
    | "plan";
  label: string;
  evidence: string;
  headline: string;
  action: string;
  scheduledFor?: string;
};
type Snapshot = Pick<HomeData, "today" | "updatedAt">;
const DAY_MS = 86_400_000;
const SOON_DAYS = 2;
const WEEK_DAYS = 7;
const PRIORITY = {
  ongoing: 0,
  today: 1,
  soon: 2,
  aged: 3,
  scheduled: 4,
  routine: 5,
  later: 6,
  planned: 7,
} as const;
const DATE_PRIORITY_RANKS = new Set<number>([PRIORITY.soon, PRIORITY.scheduled, PRIORITY.planned]);
const schoolDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
export function formatWorkDate(date: string): string {
  return shortDate.format(new Date(`${date}T12:00:00Z`)).replace(" de ", " ");
}
function daysBetween(from: string, through: string): number {
  return Math.round((Date.parse(through) - Date.parse(from)) / DAY_MS);
}
export function departureDayLabel(today: string, departure: string): string {
  const days = daysBetween(today, departure);
  if (days === 0) return "Hoje";
  if (days === 1) return "Daqui a 1 dia";
  if (days > 1) return `Daqui a ${days} dias`;
  return `Há ${-days} ${days === -1 ? "dia" : "dias"}`;
}
function relativeDay(offset: number, date: string): string {
  if (offset === 0) return "hoje";
  if (offset === 1) return "amanhã";
  if (offset > 1 && offset < WEEK_DAYS) return `em ${offset} dias`;
  return formatWorkDate(date);
}
const HEADLINES: Partial<Record<HomeGroup["kind"], string>> = {
  coverage: "Turma sem docente",
  lessons: "Acompanhe os registros de aula",
  appointments: "Conclua os atendimentos realizados",
  placement: "Defina o estágio de entrada",
  students: "Encontre a turma de cada aluno",
  allocation: "Dê andamento à espera por turma",
  semester: "Prepare a entrada dos alunos",
  nextClass: "Escolha a turma do próximo semestre",
};

type PriorityContext = { base: WorkPriority; snapshot: Snapshot };
function departurePriority(
  timing: Extract<NonNullable<HomeItem["timing"]>, { kind: "departure" }>,
  { base, snapshot }: PriorityContext,
): WorkPriority {
  const days = daysBetween(snapshot.today, timing.date);
  return {
    ...base,
    scheduledFor: timing.date,
    rank: departureRank(days),
    state: departureState(days),
    tone: days < 0 ? "destructive" : "warning",
    label: departureDayLabel(snapshot.today, timing.date),
    evidence: `Saída de docente: ${departureDayLabel(snapshot.today, timing.date).toLowerCase()}`,
  };
}
function departureRank(days: number): number {
  if (days <= 0) return PRIORITY.today;
  return days <= SOON_DAYS ? PRIORITY.soon : PRIORITY.scheduled;
}
function departureState(days: number): WorkPriority["state"] {
  if (days < 0) return "date-passed";
  return days === 0 ? "today" : "scheduled";
}
function semesterPriority(
  timing: Extract<NonNullable<HomeItem["timing"]>, { kind: "entry" }>,
  { base, snapshot }: PriorityContext,
): WorkPriority {
  const days = daysBetween(snapshot.today, timing.date);
  let rank: number = PRIORITY.planned;
  let state: WorkPriority["state"] = "plan";
  let tone: WorkPriority["tone"] = "neutral";
  let label = "Preparar continuidade";
  if (days < 0) {
    rank = PRIORITY.today;
    state = "date-passed";
    tone = "destructive";
    label = "Data de entrada passou";
  } else if (days === 0) {
    rank = PRIORITY.today;
    state = "today";
    tone = "warning";
    label = "Entrada prevista hoje";
  } else if (days <= SOON_DAYS) {
    rank = PRIORITY.soon;
    state = "soon";
    tone = "warning";
    if (days === 1) label = "Entrada prevista amanhã";
  } else if (days < WEEK_DAYS) rank = PRIORITY.scheduled;
  return {
    ...base,
    scheduledFor: timing.date,
    rank,
    state,
    tone,
    label,
    evidence: `Primeira entrada prevista ${days < 0 ? `para ${formatWorkDate(timing.date)}` : relativeDay(days, timing.date)}`,
    headline: days < 0 ? "Revise as datas de entrada" : base.headline,
    action: days < 0 ? "Revisar datas de entrada" : base.action,
  };
}
const WAITING_EVIDENCE: Partial<Record<HomeGroup["kind"], string>> = {
  placement: "Prova mais antiga recebida",
  nextClass: "Indicação mais antiga",
};
function waitingPriority(
  timing: Extract<NonNullable<HomeItem["timing"]>, { kind: "waiting" }>,
  { base, snapshot }: PriorityContext,
): WorkPriority {
  const days = Math.max(0, daysBetween(schoolDate.format(new Date(timing.since)), snapshot.today));
  let age = `há ${days} dias`;
  if (days === 0) age = "hoje";
  if (days === 1) age = "há 1 dia";
  return {
    ...base,
    rank: waitingRank(days, base.group.kind),
    tone: days >= WEEK_DAYS ? "warning" : "neutral",
    state: "waiting",
    label: days >= WEEK_DAYS ? "Espera prolongada" : "Aguardando encaminhamento",
    evidence: `${WAITING_EVIDENCE[base.group.kind] ?? "Pedido mais antigo em espera"} ${age}`,
  };
}
function waitingRank(days: number, kind: HomeGroup["kind"]): number {
  if (days >= WEEK_DAYS) return PRIORITY.aged;
  return kind === "placement" ? PRIORITY.routine : PRIORITY.later;
}
function recordPriority(
  timing: HomeItem["timing"],
  { base, snapshot }: PriorityContext,
): WorkPriority {
  if (timing?.kind !== "record")
    return { ...base, rank: PRIORITY.routine, state: "record", label: "Acompanhar registros" };
  const days = daysBetween(timing.date, snapshot.today);
  const when = days === 0 ? `hoje, até ${timing.endTime}` : `em ${formatWorkDate(timing.date)}`;
  return {
    ...base,
    rank: days >= 1 ? PRIORITY.aged : PRIORITY.routine,
    state: "record",
    label: "Acompanhar registros",
    evidence: `Encontro mais antigo ${when}`,
  };
}
function isWaitingGroup(kind: HomeGroup["kind"]): boolean {
  return kind === "placement" || kind === "allocation" || kind === "nextClass";
}
function isRecordGroup(kind: HomeGroup["kind"]): boolean {
  return kind === "lessons" || kind === "appointments";
}
function timedPriority(timing: HomeItem["timing"], context: PriorityContext): WorkPriority | null {
  switch (timing?.kind) {
    case "departure": {
      return context.base.group.kind === "coverage" ? departurePriority(timing, context) : null;
    }
    case "entry": {
      return context.base.group.kind === "semester" ? semesterPriority(timing, context) : null;
    }
    case "waiting": {
      return isWaitingGroup(context.base.group.kind) ? waitingPriority(timing, context) : null;
    }
    case "record": {
      return isRecordGroup(context.base.group.kind) ? recordPriority(timing, context) : null;
    }
    default: {
      return null;
    }
  }
}
function ordinaryPriority(base: WorkPriority, snapshot: Snapshot): WorkPriority {
  if (isRecordGroup(base.group.kind)) return recordPriority(undefined, { base, snapshot });
  if (base.group.kind === "placement") return { ...base, rank: PRIORITY.routine };
  if (base.group.kind === "semester") return { ...base, rank: PRIORITY.planned };
  return base;
}
/** Local triage policy. Counts never raise severity; old work is not a fabricated SLA. */
export function workPriority(group: HomeGroup, snapshot: Snapshot): WorkPriority {
  const base: WorkPriority = {
    group,
    rank: PRIORITY.later,
    tone: "neutral",
    state: "organize",
    label: "Para organizar",
    evidence: WORK_COPY[group.kind].scope,
    headline: HEADLINES[group.kind] ?? group.title,
    action: WORK_COPY[group.kind].action,
  };
  const timing = group.items[0]?.timing;
  const timed = timedPriority(timing, { base, snapshot });
  if (timed) return timed;
  // Missing timing remains visible without claiming today, overdue work, or elapsed wait.
  return ordinaryPriority(base, snapshot);
}
export function pedagogicalGroups(groups: HomeGroup[]): HomeGroup[] {
  return groups.filter((group) => PEDAGOGICAL_KINDS.includes(group.kind) && group.total > 0);
}
function compareWork(first: WorkPriority, second: WorkPriority): number {
  const rank = first.rank - second.rank;
  if (rank !== 0) return rank;
  if (DATE_PRIORITY_RANKS.has(first.rank) && first.scheduledFor && second.scheduledFor) {
    const date = first.scheduledFor.localeCompare(second.scheduledFor);
    if (date !== 0) return date;
  }
  return PEDAGOGICAL_KINDS.indexOf(first.group.kind) - PEDAGOGICAL_KINDS.indexOf(second.group.kind);
}
export function prioritizedWork(
  data: Pick<HomeData, "groups" | "today" | "updatedAt">,
): WorkPriority[] {
  return pedagogicalGroups(data.groups)
    .map((group) => workPriority(group, data))
    .toSorted(compareWork);
}
export function caseTiming(item: HomeItem, today: string): string | null {
  const timing = item.timing;
  if (!timing) return null;
  if (timing.kind === "waiting")
    return `Desde ${formatWorkDate(schoolDate.format(new Date(timing.since)))}`;
  if (timing.kind === "departure") return departureDayLabel(today, timing.date);
  const day = relativeDay(daysBetween(today, timing.date), timing.date);
  return timing.kind === "entry" ? `Entrada ${day}` : `Encontro em ${formatWorkDate(timing.date)}`;
}
