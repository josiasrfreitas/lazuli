import copyPt from "../../../i18n/pt";
import type { StaffRole } from "@lazuli/auth/roles";
import {
  BookOpen,
  CalendarCheck,
  ClipboardList,
  GraduationCap,
  HandCoins,
  Layers,
  Blocks,
  Receipt,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

import { canAccess } from "~/lib/access";
import { pageAccessFor } from "~/lib/page-access";

/*
 * Shortcuts into the person's daily work (issue #365): where they go from the Início most. Each is
 * offered only when the page-access map admits the role, so Secretaria never gets a link to a page
 * that would answer 403, and the list is composed for what the role does, not trimmed from the
 * administrator's.
 */

export type Shortcut = { href: string; label: string; hint: string; icon: LucideIcon };

const ALL: Readonly<Record<string, Shortcut>> = {
  aulas: {
    href: "/aulas",
    label: copyPt.lessons,
    hint: copyPt.inicioShortcutLessonsHint,
    icon: CalendarCheck,
  },
  alunos: {
    href: "/alunos",
    label: copyPt.students,
    hint: copyPt.inicioShortcutStudentsHint,
    icon: Users,
  },
  turmas: {
    href: "/turmas",
    label: copyPt.classes,
    hint: copyPt.inicioShortcutClassesHint,
    icon: Layers,
  },
  interessados: {
    href: "/interessados",
    label: copyPt.prospects,
    hint: copyPt.inicioShortcutLeadsHint,
    icon: UserPlus,
  },
  avaliacoes: {
    href: "/avaliacoes",
    label: copyPt.assessments,
    hint: copyPt.inicioShortcutAssessmentsHint,
    icon: GraduationCap,
  },
  estagios: {
    href: "/estagios",
    label: copyPt.stages,
    hint: copyPt.inicioShortcutStagesHint,
    icon: BookOpen,
  },
  planejamento: {
    href: "/planejamento",
    label: copyPt.planning,
    hint: copyPt.inicioShortcutPlanningHint,
    icon: ClipboardList,
  },
  formacao: {
    href: "/turmas/formacao",
    label: copyPt.classSetup,
    hint: copyPt.homeShortcutFormationHint,
    icon: Blocks,
  },
  despesas: {
    href: "/despesas",
    label: copyPt.expenses,
    hint: copyPt.homeShortcutExpensesHint,
    icon: Receipt,
  },
  recebiveis: {
    href: "/recebiveis",
    label: copyPt.receivables,
    hint: copyPt.inicioShortcutReceivablesHint,
    icon: HandCoins,
  },
};

/** What each profile reaches for first, in its order. */
const BY_PROFILE: Readonly<Record<"full" | "coordination" | "office", readonly string[]>> = {
  full: ["alunos", "turmas", "recebiveis", "despesas", "interessados", "aulas", "avaliacoes"],
  coordination: ["formacao", "turmas", "aulas", "avaliacoes", "planejamento", "alunos"],
  office: ["interessados", "alunos", "turmas", "aulas", "formacao", "estagios"],
};

function profileOf(role: StaffRole): keyof typeof BY_PROFILE {
  if (role === "COORDINATOR") return "coordination";
  if (role === "SECRETARY") return "office";
  return "full";
}

export function shortcutsFor(role: StaffRole): Shortcut[] {
  const profile = profileOf(role);
  return BY_PROFILE[profile].flatMap((id) => {
    const shortcut = ALL[id];
    const access = shortcut ? pageAccessFor(shortcut.href) : null;
    return shortcut && access && canAccess(role, access) ? [shortcut] : [];
  });
}
