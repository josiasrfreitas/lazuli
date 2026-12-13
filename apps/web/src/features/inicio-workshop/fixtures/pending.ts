import type { Capability } from "~/lib/access";

import { profileCan, type Profile } from "../model";

/*
 * Fictional Pendências, one line per group the current Início shows (inventory I6–I22), with the
 * capability each needs today: overdue instalments need the finance pair, contracts need
 * contracts-receivables, unrecorded lessons are listed per teacher (teacher-performance).
 */

export type PendingTone = "critical" | "attention" | "calm";
export type PendingArea = "finance" | "pedagogical" | "registration" | "lessons";

export type PendingLine = {
  id: string;
  label: string;
  /** The count, written as the line states it ("R$ 18.420", "4"). */
  count: string;
  /** What the count means, in words, so urgency is never colour alone. */
  fact: string;
  tone: PendingTone;
  area: PendingArea;
  href: string;
  requires: readonly Capability[];
};

const LINES: PendingLine[] = [
  {
    id: "atraso",
    label: "Parcelas em atraso",
    count: "R$ 18.420",
    fact: "23 contratos · 2 há mais de 90 dias",
    tone: "critical",
    area: "finance",
    href: "/recebiveis",
    requires: ["revenue-totals", "contracts-receivables"],
  },
  {
    id: "sem-docente",
    label: "Turmas sem docente",
    count: "1",
    fact: "Teens 2B começa na segunda sem professor",
    tone: "critical",
    area: "pedagogical",
    href: "/turmas",
    requires: [],
  },
  {
    id: "ocorrencias",
    label: "Ocorrências pendentes",
    count: "4",
    fact: "Uma aberta há mais de 7 dias",
    tone: "attention",
    area: "pedagogical",
    href: "/acompanhamento",
    requires: [],
  },
  {
    id: "risco",
    label: "Turmas em risco",
    count: "2",
    fact: "Abaixo do mínimo previsto para 2027.1",
    tone: "attention",
    area: "pedagogical",
    href: "/turmas/formacao",
    requires: [],
  },
  {
    id: "aulas",
    label: "Aulas sem registro",
    count: "5",
    fact: "De 3 professores, a mais antiga há 4 dias",
    tone: "attention",
    area: "lessons",
    href: "/aulas",
    requires: ["teacher-performance"],
  },
  {
    id: "criar",
    label: "Contratos a criar",
    count: "10",
    fact: "Alunos sem primeiro contrato",
    tone: "attention",
    area: "finance",
    href: "/contratos",
    requires: ["contracts-receivables"],
  },
  {
    id: "renovar",
    label: "Contratos a renovar",
    count: "9",
    fact: "Vencem nos próximos 60 dias",
    tone: "calm",
    area: "finance",
    href: "/contratos",
    requires: ["contracts-receivables"],
  },
  {
    id: "score",
    label: "Score baixo",
    count: "7",
    fact: "Abaixo de 70 ou em observação",
    tone: "calm",
    area: "pedagogical",
    href: "/alunos",
    requires: [],
  },
  {
    id: "sem-turma",
    label: "Alunos sem turma",
    count: "10",
    fact: "Aguardando a primeira turma",
    tone: "calm",
    area: "registration",
    href: "/alunos",
    requires: [],
  },
  {
    id: "anexos",
    label: "Anexos cadastrais incompletos",
    count: "12",
    fact: "Documento ou foto faltando",
    tone: "calm",
    area: "registration",
    href: "/alunos",
    requires: [],
  },
  {
    id: "nivelamentos",
    label: "Nivelamentos pendentes",
    count: "3",
    fact: "Aplicação ou correção em aberto",
    tone: "calm",
    area: "registration",
    href: "/interessados",
    requires: [],
  },
];

/** The lines a profile sees: a line it may not see is left out, never shown empty or masked. */
export function pendingFor(profile: Profile): PendingLine[] {
  return LINES.filter((line) => profileCan(profile, line.requires));
}

/** Counts for the collapsed summary: lines needing attention now and all lines. */
export function pendingSummary(lines: readonly PendingLine[]): {
  urgent: number;
  total: number;
  critical: number;
} {
  return {
    urgent: lines.filter((line) => line.tone !== "calm").length,
    critical: lines.filter((line) => line.tone === "critical").length,
    total: lines.length,
  };
}

export const AREA_LABEL: Record<PendingArea, string> = {
  finance: "Financeiro",
  pedagogical: "Pedagógico",
  registration: "Cadastro e entrada",
  lessons: "Aulas",
};
