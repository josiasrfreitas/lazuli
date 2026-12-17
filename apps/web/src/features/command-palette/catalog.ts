import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { StaffRole } from "@lazuli/auth/roles";
import type { RouterOutputs } from "@lazuli/api";
import { navSectionsFor, type NavItem } from "~/components/app-shell/nav-items";
import { canAccess, isAdministrativeRole, requires, type Access } from "~/lib/access";
import { PAGE_ACCESS } from "~/lib/page-access";
import type { Command, CommandAction } from "./model";
import { analyticsHref, MODULE_TITLE, modulesFor } from "../analytics/modules";

const ALIASES: Record<string, string[]> = {
  "/": ["inicio", "home"],
  "/alunos": ["aluno", "estudantes", "matriculas", "cadastro de aluno"],
  "/professores": ["professor", "docentes", "equipe"],
  "/turmas": ["turma", "classes", "grupos"],
  "/aulas": ["aula", "calendario", "atendimentos", "agenda", "horarios"],
  "/turmas/formacao": ["organizar semestre", "alocacao"],
  "/turmas/rematricula": ["renovacao", "proximo semestre", "quem fica", "quem sai"],
  "/analytics": ["indicadores", "graficos", "relatorios"],
  "/analytics?modulo=alunos": ["permanencia", "idades", "evolucao de alunos"],
  "/analytics?modulo=turmas": ["espera", "ppt", "vagas", "lotacao"],
  "/analytics?modulo=aula": ["pedagogico", "presenca", "chamada", "frequencia"],
  "/analytics?modulo=financeiro": [
    "financeiro",
    "financas",
    "visao financeira",
    "visao geral",
    "financeira",
    "caixa",
    "cobranca",
  ],
  "/analytics?modulo=captacao": ["comercial", "leads", "conversao", "origem"],
  "/recebiveis": [
    "receber",
    "pagamentos",
    "cobrancas",
    "mensalidades",
    "inadimplencia",
    "dividas",
    "parcelas",
  ],
  "/contratos": ["rematricula", "contrato", "contratos", "acordos", "matricula financeira"],
  "/interessados": ["lead", "interessados", "comercial", "captacao", "prospectos"],
  "/atividades": ["historico", "auditoria", "log"],
  "/ajustes": [
    "configuracoes",
    "usuarios",
    "permissoes",
    "tema",
    "aparencia",
    "idioma",
    "claro",
    "escuro",
  ],
  "/avaliacoes": ["notas", "provas", "avaliar"],
};

/** Ajustes opens from the account menu, outside the navigation, and is open to every profile. */
const SETTINGS_PAGE: Command = {
  id: "page:/ajustes",
  kind: "page",
  title: copyPt.settings,
  description: copyPt.system,
  href: "/ajustes",
  section: copyPt.system,
  keywords: ALIASES["/ajustes"] ?? [],
  icon: "page",
};

export function pageCommands(role: StaffRole): Command[] {
  return [...navigationCommands(role), SETTINGS_PAGE];
}

function navigationCommands(role: StaffRole): Command[] {
  return navSectionsFor(role).flatMap((section) => {
    const pages: Pick<NavItem, "href" | "label" | "accessibleLabel">[] = section.items.flatMap(
      (item) => {
        if (item.href === "/turmas")
          return [item, { href: "/turmas/formacao", label: copyPt.classSetup }];
        // One Analytics page; the palette also opens each module the profile may open.
        if (item.href === "/analytics")
          return [
            item,
            ...modulesFor(role).map((module) => ({
              href: analyticsHref(module),
              label: MODULE_TITLE[module],
            })),
          ];
        return [item];
      },
    );
    return pages.map((item) => ({
      id: `page:${item.href}`,
      kind: "page" as const,
      title: item.accessibleLabel ?? item.label,
      description: section.label ?? copyPt.home3,
      href: item.href,
      section: section.label ?? copyPt.system,
      keywords: ALIASES[item.href] ?? [],
      icon: pageIcon(item.href),
    }));
  });
}

function pageIcon(href: string): Command["icon"] {
  if (href === "/recebiveis" || href === analyticsHref("financeiro")) return "finance";
  if (href === "/aulas") return "calendar";
  if (href === "/contratos") return "contract";
  return "page";
}

/** The student's financial section and receivables, as the API gates them. */
const STUDENT_FINANCE: Access = requires("contracts-receivables");

type StudentAction = CommandAction & { access?: Access };

export function studentActions(id: string, role: StaffRole): CommandAction[] {
  const path = `/alunos/${encodeURIComponent(id)}`;
  const actions: StudentAction[] = [
    {
      id: `student:${id}:pedagogy`,
      title: copyPt.openAcademic,
      description: copyPt.enrollmentAttendanceAndMonitoring,
      href: `${path}?secao=pedagogico`,
      icon: "pedagogy",
    },
    {
      id: `student:${id}:finance`,
      title: copyPt.openFinancial,
      description: copyPt.balancesInstallmentsAndTreatatives,
      href: `${path}?secao=financeiro`,
      icon: "finance",
      access: STUDENT_FINANCE,
    },
    {
      id: `student:${id}:follow-up`,
      title: copyPt.seeFollowUp,
      description: copyPt.eventsAndInterventions,
      href: `${path}?secao=pedagogico#acompanhamento`,
      icon: "pedagogy",
    },
    {
      id: `student:${id}:receivables`,
      title: copyPt.viewReceipts,
      description: copyPt.allChargesOfThisStudent,
      href: `/recebiveis?aluno=${encodeURIComponent(id)}`,
      icon: "finance",
      access: STUDENT_FINANCE,
    },
  ];
  return actions.flatMap(({ access, ...action }) =>
    access === undefined || canAccess(role, access) ? [action] : [],
  );
}

export function contextCommands(role: StaffRole, pathname: string): Command[] {
  if (!isAdministrativeRole(role)) return [];
  const student = /^\/alunos\/([\da-f-]+)$/i.exec(pathname)?.[1];
  if (!student) return [];
  return studentActions(student, role).map((action) => ({
    ...action,
    title: action.title.replace("Abrir ", "") + (" " + copyPt.ofThisStudent),
    kind: "action",
    section: copyPt.onThisPage,
    keywords: [action.title, action.description],
  }));
}

type Lookup = RouterOutputs["commandSearch"]["lookup"];
export function entityCommands(data: Lookup | undefined, role: StaffRole): Command[] {
  if (!data) return [];
  const teacherRecord = canAccess(role, PAGE_ACCESS["/professores/[id]"]);
  return [
    ...studentEntityCommands(data.students, role),
    ...data.teachers.map((row): Command => ({
      id: `teacher:${row.id}`,
      kind: "teacher",
      title: row.name,
      description: copyPt.teachersScheduleAndClasses,
      section: copyPt.teachers,
      // Without the record, the teacher list filtered by name shows classes and schedule.
      href: teacherRecord
        ? `/professores/${row.id}`
        : `/professores?${new URLSearchParams({ busca: row.name })}`,
      icon: "teacher",
      keywords: [],
      matchedEntity: true,
    })),
    ...data.classes.map((row): Command => ({
      id: `class:${row.id}`,
      kind: "class",
      title: row.name,
      description: `${row.semester}${row.status === "ACTIVE" ? "" : " " + copyPt.bulletFiled}`,
      section: copyPt.classes,
      href: `/turmas/${row.id}`,
      icon: "class",
      keywords: [row.code],
      matchedEntity: true,
    })),
    ...data.leads.map((row): Command => ({
      id: `lead:${row.id}`,
      kind: "lead",
      title: row.name,
      description: copyPt.registerAndNextSteps,
      section: copyPt.prospects,
      href: `/interessados/${row.id}`,
      icon: "lead",
      keywords: [],
      matchedEntity: true,
    })),
  ];
}

function studentEntityCommands(rows: Lookup["students"], role: StaffRole): Command[] {
  return rows.map((row): Command => ({
    id: `student:${row.id}`,
    kind: "student",
    title: row.name,
    description:
      row.classes.length > 0
        ? row.classes.map((group) => group.name).join(" · ")
        : copyPt.noCurrentEnrollment,
    section: copyPt.students,
    href: `/alunos/${row.id}?secao=pedagogico`,
    icon: "student",
    keywords: [],
    matchedEntity: true,
    actions: [
      ...studentActions(row.id, role),
      ...row.classes.map((group): CommandAction => ({
        id: `class:${group.id}`,
        title: formatMessage(copyPt.formatOpenClass, group.name),
        description: copyPt.currentStudentClass,
        href: `/turmas/${group.id}`,
        icon: "class",
      })),
    ],
  }));
}
