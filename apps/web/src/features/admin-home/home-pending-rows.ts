import {
  BookOpen,
  CalendarClock,
  CalendarX2,
  CircleDollarSign,
  ClipboardList,
  DoorOpen,
  FilePen,
  GraduationCap,
  MessageSquareWarning,
  NotebookPen,
  Paperclip,
  Radar,
  RefreshCw,
  TrendingDown,
  UserRoundPlus,
  UserRoundSearch,
  UserRoundX,
  type LucideIcon,
} from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { formatBRLFromCents } from "~/lib/format";
import {
  departureTone,
  documentsTone,
  healthTone,
  occurrenceTone,
  renewalTone,
  tier,
  URGENCY_LIMITS,
  type TierBounds,
  type UrgencyTier,
} from "~/lib/pending-urgency";
import type { HomeGroup, HomeItem } from "./home-parts";
import { departureDayLabel } from "./home-work-model";

/**
 * Pure pieces of the home Pendências block: the group catalog (title, icon, area, destination)
 * and the mapping of every API record onto one calm case line.
 */

/** Identity colour of a group: what the work is about, never how urgent it is. */
export type PendingArea = "finance" | "pedagogical" | "registration" | "lessons" | "appointments";

export type PendingGroupId =
  | "overdue"
  | "occurrences"
  | "health"
  | "coverage"
  | "formation"
  | "planning"
  | "lessons"
  | "appointments"
  | "renewals"
  | "contract"
  | "materials"
  | "class"
  | "documents"
  | "nextClass"
  | "semester"
  | "placement"
  | "allocation";

export type PendingRow = {
  id: string;
  title: string;
  href: string;
  /** The operational fact that decides the next step, such as days overdue. */
  fact: string;
  tone: UrgencyTier;
  detail?: string;
  amount?: string;
  /** Short labels shown as chips in place of the fact, e.g. the missing attachments. */
  chips?: string[];
};

export type PendingGroupMeta = {
  id: PendingGroupId;
  title: string;
  icon: LucideIcon;
  area: PendingArea;
  noun: readonly [string, string];
  destination: { href: string; label: string };
  /** Short words for each tier of this group, used by the filter chips. */
  tierLabels: Partial<Record<UrgencyTier, string>>;
  empty: string;
};

type OverdueContract = RouterOutputs["dashboard"]["overdueContracts"][number];
type Lesson = RouterOutputs["dashboard"]["pendingLessonPage"]["lessons"][number];
export type FormationPlan = RouterOutputs["semesterOrganization"]["detail"]["plans"][number];

const DAY_MS = 86_400_000;
const FOURTEEN_DAYS_OR_MORE = "há 14+ dias";
const SEVEN_TO_THIRTEEN_DAYS = "há 7–13 dias";
const FORTY_FIVE_PLUS_DAYS = "há 45+ dias";
const TWENTY_ONE_TO_FORTY_FOUR_DAYS = "há 21–44 dias";
const SEVEN_TO_TWENTY_DAYS = "há 7–20 dias";
const RECORD_TIERS = {
  critical: FOURTEEN_DAYS_OR_MORE,
  attention: SEVEN_TO_THIRTEEN_DAYS,
  info: "há até 6 dias",
};
const students = (filter: string, label: string): PendingGroupMeta["destination"] => ({
  href: `/alunos?pendencias=${filter}`,
  label,
});

/** Display order is fixed so a group is always found in the same place. */
export const PENDING_GROUPS: readonly PendingGroupMeta[] = [
  {
    id: "overdue",
    title: "Parcelas em atraso",
    icon: CircleDollarSign,
    area: "finance",
    noun: ["contrato", "contratos"],
    destination: students("overdue", "alunos com parcelas em atraso"),
    tierLabels: { critical: "90+ dias", attention: "30–89 dias", info: "até 29 dias" },
    empty: "Nenhuma parcela em atraso.",
  },
  {
    id: "occurrences",
    title: "Ocorrências pendentes",
    icon: MessageSquareWarning,
    area: "pedagogical",
    noun: ["ocorrência", "ocorrências"],
    destination: students("occurrences", "alunos com ocorrências pendentes"),
    tierLabels: {
      critical: "abertas há 7+ dias",
      attention: "em acompanhamento há 30+ dias",
      info: "a tratar ou em acompanhamento",
    },
    empty: "Nenhuma ocorrência pendente.",
  },
  {
    id: "health",
    title: "Score baixo",
    icon: TrendingDown,
    area: "pedagogical",
    noun: ["aluno", "alunos"],
    destination: students("health", "alunos com score baixo"),
    tierLabels: { critical: "abaixo de 50", info: "entre 50 e 69 ou em observação" },
    empty: "Nenhum aluno com score baixo.",
  },
  {
    id: "coverage",
    title: "Turmas sem docente",
    icon: UserRoundX,
    area: "lessons",
    noun: ["docente de saída", "docentes de saída"],
    destination: { href: "/turmas", label: "turmas" },
    tierLabels: {
      critical: "saída já ocorrida",
      attention: "saída em até 14 dias ou sem docente",
      info: "saída marcada",
    },
    empty: "Nenhuma turma sem docente.",
  },
  {
    id: "formation",
    title: "Turmas em risco",
    icon: Radar,
    area: "lessons",
    noun: ["turma", "turmas"],
    destination: { href: "/turmas/formacao", label: "formação de turmas" },
    tierLabels: { info: "abaixo do mínimo" },
    empty: "Nenhuma turma em risco.",
  },
  {
    id: "planning",
    title: "Planejamento a revisar",
    icon: ClipboardList,
    area: "lessons",
    noun: ["pendência", "pendências"],
    destination: { href: "/turmas", label: "turmas" },
    tierLabels: { info: "a revisar" },
    empty: "Nenhum planejamento fora do período letivo ou sem programação.",
  },
  {
    id: "lessons",
    title: "Aulas sem registro",
    icon: NotebookPen,
    area: "lessons",
    noun: ["aula", "aulas"],
    destination: { href: "/aulas", label: "agenda de aulas" },
    tierLabels: RECORD_TIERS,
    empty: "Nenhuma aula sem registro.",
  },
  {
    id: "appointments",
    title: "Atendimentos sem registro",
    icon: CalendarClock,
    area: "appointments",
    noun: ["atendimento", "atendimentos"],
    destination: students("appointments", "alunos com atendimentos sem registro"),
    tierLabels: RECORD_TIERS,
    empty: "Nenhum atendimento para finalizar.",
  },
  {
    id: "renewals",
    title: "Contratos a renovar",
    icon: RefreshCw,
    area: "finance",
    noun: ["contrato", "contratos"],
    destination: students("renewals", "alunos com contratos a renovar"),
    tierLabels: { attention: "em até 7 dias", info: "em 8–30 dias" },
    empty: "Nenhum contrato para rematrícula nos próximos 60 dias.",
  },
  {
    id: "contract",
    title: "Contratos a criar",
    icon: FilePen,
    area: "finance",
    noun: ["aluno", "alunos"],
    destination: students("contract", "alunos sem contrato"),
    tierLabels: {
      critical: FOURTEEN_DAYS_OR_MORE,
      attention: SEVEN_TO_THIRTEEN_DAYS,
      info: "há 3–6 dias",
    },
    empty: "Nenhum aluno sem contrato.",
  },
  {
    id: "materials",
    title: "Próximos livros a adquirir",
    icon: BookOpen,
    area: "finance",
    noun: ["aluno", "alunos"],
    destination: students("materials", "alunos com livro a adquirir"),
    tierLabels: {},
    empty: "Nenhum livro a adquirir.",
  },
  {
    id: "class",
    title: "Alunos sem turma",
    icon: UserRoundPlus,
    area: "registration",
    noun: ["aluno", "alunos"],
    destination: students("class", "alunos sem turma"),
    tierLabels: {
      critical: FORTY_FIVE_PLUS_DAYS,
      attention: TWENTY_ONE_TO_FORTY_FOUR_DAYS,
      info: SEVEN_TO_TWENTY_DAYS,
    },
    empty: "Nenhum aluno aguardando a primeira turma.",
  },
  {
    id: "documents",
    title: "Anexos cadastrais incompletos",
    icon: Paperclip,
    area: "registration",
    noun: ["aluno", "alunos"],
    destination: students("documents", "alunos com anexos incompletos"),
    tierLabels: { info: "anexos a completar" },
    empty: "Nenhum aluno com anexos cadastrais pendentes.",
  },
  {
    id: "nextClass",
    title: "Sem turma no próximo semestre",
    icon: CalendarX2,
    area: "registration",
    // One case per placement: a student can wait in two tracks or periods at once.
    noun: ["indicação", "indicações"],
    destination: students("nextClass", "alunos sem turma no próximo semestre"),
    tierLabels: {
      critical: FORTY_FIVE_PLUS_DAYS,
      attention: TWENTY_ONE_TO_FORTY_FOUR_DAYS,
      info: SEVEN_TO_TWENTY_DAYS,
    },
    empty: "Nenhum aluno sem turma no próximo semestre.",
  },
  {
    id: "semester",
    title: "Entradas em turma por confirmar",
    icon: DoorOpen,
    area: "registration",
    noun: ["aluno", "alunos"],
    destination: students("semester", "alunos com entrada por confirmar"),
    tierLabels: {},
    empty: "Nenhuma entrada por confirmar.",
  },
  {
    id: "placement",
    title: "Nivelamentos pendentes",
    icon: GraduationCap,
    area: "registration",
    noun: ["nivelamento", "nivelamentos"],
    destination: students("placement", "alunos com nivelamento pendente"),
    tierLabels: {},
    empty: "Nenhum nivelamento pendente.",
  },
  {
    id: "allocation",
    title: "Interessados aguardando turma",
    icon: UserRoundSearch,
    area: "registration",
    noun: ["interessado", "interessados"],
    destination: students("allocation", "alunos aguardando alocação"),
    tierLabels: {
      critical: FORTY_FIVE_PLUS_DAYS,
      attention: TWENTY_ONE_TO_FORTY_FOUR_DAYS,
      info: SEVEN_TO_TWENTY_DAYS,
    },
    empty: "Nenhum interessado aguardando turma.",
  },
];

/** The home API names two queues differently from the students filter. */
export const GROUP_OF_KIND: Record<HomeGroup["kind"], PendingGroupId> = {
  health: "health",
  occurrences: "occurrences",
  coverage: "coverage",
  planning: "planning",
  lessons: "lessons",
  appointments: "appointments",
  placement: "placement",
  allocation: "allocation",
  students: "class",
  documents: "documents",
  contracts: "contract",
  renewals: "renewals",
  materials: "materials",
  semester: "semester",
  nextClass: "nextClass",
};

export const plural = (count: number, [one, many]: readonly [string, string]): string =>
  `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
const days = (count: number): string => plural(count, ["dia", "dias"]);
const since = (count: number): string => (count <= 0 ? "Desde hoje" : `Há ${days(count)}`);
const shortDate = (date: string): string => date.split("-").toReversed().slice(0, 2).join("/");
export const money = (cents: number): string => formatBRLFromCents(cents);

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
}

const link = (item: HomeItem): string | null =>
  item.action.kind === "link" ? item.action.href : null;

const DOCUMENT_LABELS = {
  student: "Identidade aluno",
  guardian: "Responsável",
  residence: "Residência",
  photo: "Foto",
} as const;

type RowInput = { item: HomeItem; today: string };
type RowBuilder = (input: RowInput) => PendingRow | null;

function waitingRow(limits: TierBounds, href: (item: HomeItem) => string): RowBuilder {
  return ({ item, today }) => {
    const age = item.date ? Math.max(0, daysBetween(item.date, today)) : null;
    return {
      id: item.id,
      title: item.title,
      href: href(item),
      fact: age === null ? "Aguardando" : since(age),
      tone: age === null ? "calm" : tier(age, limits),
      ...(item.date ? { detail: `Cadastro em ${shortDate(item.date)}` } : {}),
    };
  };
}

function occurrenceRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const [status = "", subject = ""] = item.detail.split(" · ");
  const age = item.date ? Math.max(0, daysBetween(item.date, today)) : 0;
  const open = status === "Aberta";
  return {
    id: item.id,
    title: item.title,
    href,
    fact: `${open ? "Aberta" : "Acompanhar"} · ${since(age).toLowerCase()}`,
    tone: occurrenceTone({ oldestOpen: open, oldestDays: age }),
    detail: subject,
  };
}

const MAX_SCORE = 100;

function healthRow({ item }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const score = Number(/Score (\d+)/u.exec(item.detail)?.[1] ?? MAX_SCORE);
  const observing = item.detail.includes("observação");
  return {
    id: item.id,
    title: item.title,
    href,
    fact: observing ? `Score ${score} · observação` : `Score ${score}`,
    tone: healthTone({ score, observing }),
    detail: observing && item.date ? `Em observação até ${shortDate(item.date)}` : "Abaixo de 70",
  };
}

function coverageRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const departure = item.timing?.kind === "departure" ? item.timing.date : null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: departure ? departureDayLabel(today, departure) : "Sem docente",
    tone: departureTone(departure ? daysBetween(today, departure) : null),
    detail: item.detail,
  };
}

function planningFact(detail: string): string {
  const outside = /(\d+) ite/u.exec(detail)?.[1];
  if (outside) return plural(Number(outside), ["item fora", "itens fora"]);
  return detail.startsWith("Programação não importada") ? "Sem programação" : "A revisar";
}

function planningRow({ item }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: planningFact(item.detail),
    tone: "info",
    detail: item.detail,
  };
}

function appointmentFact(age: number | null): string {
  if (age === null) return "Sem registro";
  return age === 0 ? "Hoje" : `Há ${days(age)}`;
}

function appointmentRow({ item, today }: RowInput): PendingRow | null {
  if (item.action.kind !== "appointment" || !item.action.studentId) return null;
  const age = item.ageDays ?? (item.date ? Math.max(0, daysBetween(item.date, today)) : null);
  return {
    id: item.id,
    title: item.title,
    href: `/alunos/${item.action.studentId}?secao=pedagogico&atendimento=${item.id}&voltar=%2F`,
    fact: appointmentFact(age),
    tone: age === null ? "calm" : tier(age, URGENCY_LIMITS.appointments),
    ...(item.date ? { detail: `${shortDate(item.date)} · ${item.detail.split(" · ")[0]}` } : {}),
  };
}

function renewalFact(left: number | null): string {
  if (left === null) return "A renovar";
  return left === 0 ? "Termina hoje" : `Em ${days(left)}`;
}

function renewalRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  if (!href) return null;
  const left = item.date ? Math.max(0, daysBetween(today, item.date)) : null;
  return {
    id: item.id,
    title: item.title,
    href,
    fact: renewalFact(left),
    tone: left === null ? "calm" : renewalTone(left),
    ...(item.date ? { detail: `Término ${shortDate(item.date)}` } : {}),
  };
}

function documentRow({ item }: RowInput): PendingRow {
  const missing = item.missingDocuments ?? [];
  return {
    id: item.id,
    title: item.title,
    href: `/alunos/${item.id}?secao=cadastro`,
    fact: `Sem ${plural(missing.length, ["anexo", "anexos"])}`,
    tone: documentsTone(missing.length),
    detail: `Faltam: ${missing.map((kind) => DOCUMENT_LABELS[kind]).join(", ")}`,
    chips: missing.map((kind) => DOCUMENT_LABELS[kind]),
  };
}

function plainRow(fact: (item: HomeItem) => string, href?: (item: HomeItem) => string): RowBuilder {
  return ({ item }) => {
    const target = href ? href(item) : link(item);
    if (!target) return null;
    return {
      id: item.id,
      title: item.title,
      href: target,
      fact: fact(item),
      tone: "calm",
      detail: item.detail,
    };
  };
}

/** Placement recorded without a class: the wait since it was recorded sets the tier. */
function nextClassRow({ item, today }: RowInput): PendingRow | null {
  const href = link(item);
  const age = item.date ? Math.max(0, daysBetween(item.date, today)) : 0;
  const fact = age === 0 ? "Indicado hoje" : `Indicado há ${days(age)}`;
  const tone = tier(age, URGENCY_LIMITS.classWaiting);
  return href ? { id: item.id, title: item.title, href, fact, tone, detail: item.detail } : null;
}

function placementFact(item: HomeItem): string {
  if (item.placementPhase === "CORRECTION") return "Corrigir prova";
  return item.date ? `Aplicação ${shortDate(item.date)}` : "A agendar";
}

const ROWS: Record<HomeGroup["kind"], RowBuilder> = {
  occurrences: occurrenceRow,
  health: healthRow,
  coverage: coverageRow,
  planning: planningRow,
  // Lessons arrive per teacher through `pendingLessonPage`; see `lessonRow`.
  lessons: () => null,
  appointments: appointmentRow,
  renewals: renewalRow,
  contracts: waitingRow(
    URGENCY_LIMITS.contractWaiting,
    (item) => `/alunos/${item.id}?criarContrato=1&voltar=%2F`,
  ),
  students: waitingRow(URGENCY_LIMITS.classWaiting, (item) => `/alunos/${item.id}?voltar=%2F`),
  documents: documentRow,
  materials: plainRow(
    (item) => item.detail,
    (item) => `/alunos/${item.id}?secao=financeiro&material=1`,
  ),
  semester: plainRow((item) =>
    item.date ? `Entrada ${shortDate(item.date)}` : "Entrada a definir",
  ),
  nextClass: nextClassRow,
  placement: plainRow(placementFact),
  allocation: ({ item, today }) => {
    const href = link(item);
    if (!href) return null;
    const row = waitingRow(URGENCY_LIMITS.classWaiting, () => href)({ item, today });
    return row && { ...row, detail: item.detail };
  },
};

export function homeItemRow(kind: HomeGroup["kind"], input: RowInput): PendingRow | null {
  return ROWS[kind](input);
}

export function overdueRow(contract: OverdueContract): PendingRow {
  return {
    id: contract.contractId,
    title: contract.studentName,
    href: `/alunos/${contract.studentId}?secao=financeiro&voltar=%2F`,
    fact: days(contract.overdueDays),
    tone: tier(contract.overdueDays, URGENCY_LIMITS.overdue),
    detail: plural(contract.installmentCount, ["parcela vencida", "parcelas vencidas"]),
    amount: money(contract.balanceCents),
  };
}

const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });

export function lessonRow(lesson: Lesson, teacherName: string): PendingRow {
  const day = weekday.format(new Date(`${lesson.date}T12:00:00Z`)).replace(".", "");
  return {
    id: lesson.id,
    title: `${teacherName} · ${day} ${shortDate(lesson.date)} · ${lesson.className}`,
    href: `/turmas/${lesson.classId}?secao=aulas&aula=${lesson.id}&voltar=%2F`,
    fact: lesson.ageDays === 0 ? "Hoje" : `Há ${days(lesson.ageDays)}`,
    tone: tier(lesson.ageDays, URGENCY_LIMITS.lessons),
    detail: `${lesson.startTime} · sem ${lesson.missing.join(" e ")}`,
  };
}

export function formationRow(plan: FormationPlan, semesterId: string): PendingRow {
  return {
    id: plan.id,
    title: plan.name,
    href: `/turmas/formacao?semestre=${semesterId}&turma=${plan.id}`,
    fact: "Abaixo do mínimo",
    tone: "info",
    detail: "Alunos previstos abaixo do mínimo",
  };
}

/** Worst lesson tier from the home preview: recent lessons plus the oldest older one. */
export function lessonPreviewTiers(group: HomeGroup | undefined, today: string): UrgencyTier[] {
  if (!group) return [];
  const items = [...group.items, ...(group.historyItem ? [group.historyItem] : [])];
  return items.flatMap((item) =>
    item.date ? [tier(Math.max(0, daysBetween(item.date, today)), URGENCY_LIMITS.lessons)] : [],
  );
}

/** Overdue tiers before the contracts load, from the receivables aging buckets (≤30, ≤60, ≤90, >90). */
export function agingTier(aging: readonly { count: number }[]): UrgencyTier {
  const counts = aging.map((bucket) => bucket.count);
  if ((counts[3] ?? 0) > 0) return "critical";
  if (counts.slice(1).some((count) => count > 0)) return "attention";
  return (counts[0] ?? 0) > 0 ? "info" : "calm";
}

/** One terse, muted line under a group's title; a part with `tone` is an urgent fact. */
export type PendingSubtitle = Array<{ text: string; tone?: UrgencyTier }>;

const URGENT = new Set<UrgencyTier>(["critical", "attention"]);
const part = (text: string, tone?: UrgencyTier): PendingSubtitle[number] =>
  tone && URGENT.has(tone) ? { text, tone } : { text };
const shortMonth = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});
const dayMonth = (date: string): string =>
  shortMonth
    .format(new Date(`${date}T12:00:00Z`))
    .replace(" de ", " ")
    .replace(".", "");
const ageOf = (date: string | null | undefined, today: string): number =>
  date ? Math.max(0, daysBetween(date, today)) : 0;

/** Static lines where the preview order cannot support a "worst" or "oldest" claim. */
const STATIC_SUBTITLES: Partial<Record<HomeGroup["kind"], string>> = {
  documents: "Anexos do cadastro a completar",
  materials: "Fim do estágio",
  placement: "Aplicação ou correção pendente",
  planning: "Itens fora do período ou programação ausente",
};

/**
 * The single most actionable fact the home data supports. Server order makes the first preview
 * item the oldest (or lowest score, or soonest end) for the queues used here.
 */
type SubtitleInput = { group: HomeGroup; first: HomeItem; row: PendingRow; age: string };
const oldestFact = ({ row }: SubtitleInput): PendingSubtitle => [
  part(`Mais antigo ${row.fact.toLowerCase()}`, row.tone),
];
const SUBTITLES: Partial<Record<HomeGroup["kind"], (input: SubtitleInput) => PendingSubtitle>> = {
  health: ({ row }) => [part(`Menor score ${/\d+/u.exec(row.fact)?.[0] ?? ""}`.trim(), row.tone)],
  occurrences: ({ row, age }) => [part(`Mais antiga ${age}`, row.tone)],
  appointments: oldestFact,
  students: oldestFact,
  contracts: oldestFact,
  allocation: oldestFact,
  nextClass: ({ row, age }) => [part(`Mais antigo ${age}`, row.tone)],
  renewals: ({ row }) => [
    part(`Próximo término ${row.fact.toLowerCase().replace("termina ", "")}`, row.tone),
  ],
  semester: ({ group, first }) => [
    part(first.date ? `Primeira entrada ${dayMonth(first.date)}` : group.description),
  ],
  coverage: ({ row }) => [part(`Saída ${row.fact.toLowerCase()}`, row.tone)],
};

export function groupSubtitle(group: HomeGroup, today: string): PendingSubtitle {
  const fixed = STATIC_SUBTITLES[group.kind];
  if (fixed) return [part(fixed)];
  const first = (group.kind === "appointments" ? group.historyItem : undefined) ?? group.items[0];
  const row = first ? homeItemRow(group.kind, { item: first, today }) : null;
  const subtitle = SUBTITLES[group.kind];
  if (!first || !row || !subtitle) return [part(group.description)];
  return subtitle({ group, first, row, age: since(ageOf(first.date, today)).toLowerCase() });
}

/** "3 docentes · mais antiga há 35 dias", from the summaries and the oldest preview lesson. */
export function lessonSubtitle({
  teachers,
  group,
  today,
}: {
  teachers: number;
  group: HomeGroup | undefined;
  today: string;
}): PendingSubtitle {
  const oldest = group?.historyItem?.date ?? group?.items[0]?.date;
  const people = part(plural(teachers, ["docente", "docentes"]));
  if (!oldest) return [people];
  const age = ageOf(oldest, today);
  return [
    people,
    part(`mais antiga ${since(age).toLowerCase()}`, tier(age, URGENCY_LIMITS.lessons)),
  ];
}

/** "R$ 40.700,00 · 7 há 90+ dias" once the contracts are in; the amount alone before. */
export function overdueSubtitle(amount: string, rows: PendingRow[] | null): PendingSubtitle {
  const critical = rows?.filter((row) => row.tone === "critical").length ?? 0;
  return critical > 0
    ? [part(amount), part(`${critical.toLocaleString("pt-BR")} há 90+ dias`, "critical")]
    : [part(amount)];
}
