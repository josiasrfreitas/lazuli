import type { StaffRole } from "@lazuli/auth";
import type { RouterOutputs } from "@lazuli/api";
import { navSectionsFor } from "~/components/app-shell/nav-items";
import { RESTORE_HINTS_REQUEST, withGuideRequest } from "~/features/guidance/model";
import { tours } from "~/features/guidance/registry";
import type { Command, CommandAction } from "./model";

const ALIASES: Record<string, string[]> = {
  "/": ["inicio", "home"],
  "/alunos": ["aluno", "estudantes", "matriculas", "cadastro de aluno"],
  "/professores": ["professor", "docentes", "equipe"],
  "/turmas": ["turma", "classes", "grupos"],
  "/aulas": ["aula", "calendario", "atendimentos", "agenda", "horarios"],
  "/turmas/formacao": ["organizar semestre", "alocacao"],
  "/financeiro": ["financeiro", "financas", "visao geral", "financeira"],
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
  "/ajustes": ["configuracoes", "usuarios", "permissoes"],
  "/avaliacoes": ["notas", "provas", "avaliar"],
};

export function pageCommands(role: StaffRole): Command[] {
  return navSectionsFor(role).flatMap((section) => {
    const pages = section.items.flatMap((item) =>
      item.href === "/turmas"
        ? [item, { href: "/turmas/formacao", label: "Formação de turmas" }]
        : [item],
    );
    return pages.map((item) => ({
      id: `page:${item.href}`,
      kind: "page" as const,
      title: item.label,
      description: section.label ?? "Página inicial",
      href: item.href,
      section: section.label ?? "Sistema",
      keywords: ALIASES[item.href] ?? [],
      icon: pageIcon(item.href),
    }));
  });
}

function pageIcon(href: string): Command["icon"] {
  if (href === "/recebiveis" || href === "/financeiro") return "finance";
  if (href === "/aulas") return "calendar";
  if (href === "/contratos") return "contract";
  return "page";
}

export function studentActions(id: string): CommandAction[] {
  const path = `/alunos/${encodeURIComponent(id)}`;
  return [
    {
      id: `student:${id}:pedagogy`,
      title: "Abrir Pedagógico",
      description: "Matrícula, frequência e acompanhamento",
      href: `${path}?secao=pedagogico`,
      icon: "pedagogy",
    },
    {
      id: `student:${id}:finance`,
      title: "Abrir Financeiro",
      description: "Saldos, parcelas e tratativas",
      href: `${path}?secao=financeiro`,
      icon: "finance",
    },
    {
      id: `student:${id}:follow-up`,
      title: "Ver acompanhamento",
      description: "Ocorrências e intervenções",
      href: `${path}?secao=pedagogico#acompanhamento`,
      icon: "pedagogy",
    },
    {
      id: `student:${id}:receivables`,
      title: "Ver recebíveis",
      description: "Todas as cobranças deste aluno",
      href: `/recebiveis?aluno=${encodeURIComponent(id)}`,
      icon: "finance",
    },
  ];
}

export function contextCommands(role: StaffRole, pathname: string): Command[] {
  if (role !== "ADMIN" && role !== "SYSTEM_ADMIN") return [];
  const student = /^\/alunos\/([\da-f-]+)$/i.exec(pathname)?.[1];
  if (!student) return [];
  return studentActions(student).map((action) => ({
    ...action,
    title: action.title.replace("Abrir ", "") + " deste aluno",
    kind: "action",
    section: "Nesta página",
    keywords: [action.title, action.description],
  }));
}

const HELP_KEYWORDS = ["ajuda", "como funciona", "tutorial", "passo a passo", "dicas"];

/** Tours and the hint reset; offered only while searching, so they never crowd the list. */
export function guidanceCommands(role: StaffRole, location: string): Command[] {
  if (role !== "ADMIN" && role !== "SYSTEM_ADMIN") return [];
  return [
    ...tours.map((tour): Command => ({
      id: `guide:${tour.id}`,
      kind: "page",
      title: `Como funciona: ${tour.title}`,
      description: tour.summary,
      href: withGuideRequest(tour.entry, tour.id),
      section: "Ajuda",
      keywords: [...HELP_KEYWORDS, ...tour.keywords],
      icon: "help",
    })),
    {
      id: "guide:restore-hints",
      kind: "page",
      title: "Mostrar dicas escondidas",
      description: "Traz de volta as dicas que você dispensou",
      href: withGuideRequest(location, RESTORE_HINTS_REQUEST),
      section: "Ajuda",
      keywords: HELP_KEYWORDS,
      icon: "help",
    },
  ];
}

type Lookup = RouterOutputs["commandSearch"]["lookup"];
export function entityCommands(data: Lookup | undefined): Command[] {
  if (!data) return [];
  return [
    ...studentEntityCommands(data.students),
    ...data.teachers.map((row): Command => ({
      id: `teacher:${row.id}`,
      kind: "teacher",
      title: row.name,
      description: "Agenda e turmas do docente",
      section: "Docentes",
      href: `/professores/${row.id}`,
      icon: "teacher",
      keywords: [],
      matchedEntity: true,
    })),
    ...data.classes.map((row): Command => ({
      id: `class:${row.id}`,
      kind: "class",
      title: row.name,
      description: `${row.code} · ${row.semester}${row.status === "ACTIVE" ? "" : " · Arquivada"}`,
      section: "Turmas",
      href: `/turmas/${row.id}`,
      icon: "class",
      keywords: [row.code],
      matchedEntity: true,
    })),
    ...data.leads.map((row): Command => ({
      id: `lead:${row.id}`,
      kind: "lead",
      title: row.name,
      description: "Cadastro e próximos passos",
      section: "Interessados",
      href: `/interessados/${row.id}`,
      icon: "lead",
      keywords: [],
      matchedEntity: true,
    })),
  ];
}

function studentEntityCommands(rows: Lookup["students"]): Command[] {
  return rows.map((row): Command => ({
    id: `student:${row.id}`,
    kind: "student",
    title: row.name,
    description:
      row.classes.length > 0
        ? row.classes.map((group) => group.name).join(" · ")
        : "Sem matrícula vigente",
    section: "Alunos",
    href: `/alunos/${row.id}?secao=pedagogico`,
    icon: "student",
    keywords: [],
    matchedEntity: true,
    actions: [
      ...studentActions(row.id),
      ...row.classes.map((group): CommandAction => ({
        id: `class:${group.id}`,
        title: `Abrir turma ${group.name}`,
        description: "Turma atual do aluno",
        href: `/turmas/${group.id}`,
        icon: "class",
      })),
    ],
  }));
}
