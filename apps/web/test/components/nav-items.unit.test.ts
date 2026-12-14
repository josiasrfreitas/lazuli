import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  homeHrefFor,
  matchesNavHref,
  navBreadcrumbFor,
  navItemsFor,
  navReturnFor,
  navSectionsFor,
  type NavSection,
} from "../../src/components/app-shell/nav-items.js";

const STUDENTS_PATH = "/alunos";
const TEACHERS_PATH = "/professores";
const LEADS_PATH = "/interessados";
const ANALYTICS_PATH = "/financeiro";
const CLASSES_PATH = "/turmas";
const ASSESSMENTS_PATH = "/avaliacoes";
const CLASS_RECORDS_PATH = "/aulas";
const MATERIALS_PATH = "/estagios";
const RECEIVABLES_PATH = "/recebiveis";
const CONTRACTS_PATH = "/contratos";
const SETTINGS_PATH = "/ajustes";
const ACTIVITY_PATH = "/atividades";
const SCHOOL_LOCATION_PATH = "/configuracoes/presenca";
const TEACHER_PATHS = [
  "/professor",
  "/professor/agenda",
  "/professor/turmas",
  "/professor/alunos",
  ASSESSMENTS_PATH,
  "/professor/acompanhamento",
  "/professor/analytics",
];
const STUDENTS_LABEL = "Alunos";
const PEDAGOGICAL_LABEL = "Pedagógico";

function sectionSummary(section: NavSection): { label: string | null; items: string[] } {
  return { label: section.label, items: section.items.map((item) => item.label) };
}

function sectionsSummary(sections: NavSection[]): ReturnType<typeof sectionSummary>[] {
  return sections.map((section) => sectionSummary(section));
}

void describe("role-aware navigation", () => {
  void it("shows administrative organization only to administrators and teaching work to teachers", () => {
    assert.deepEqual(
      navItemsFor("ADMIN").map((item) => item.href),
      [
        "/",
        "/analytics",
        "/pedagogico/analytics",
        STUDENTS_PATH,
        TEACHERS_PATH,
        CLASSES_PATH,
        CLASS_RECORDS_PATH,
        MATERIALS_PATH,
        "/comercial/analytics",
        "/colaboradores",
        LEADS_PATH,
        ANALYTICS_PATH,
        CONTRACTS_PATH,
        RECEIVABLES_PATH,
        "/despesas",
        "/parcelas-a-pagar",
        ACTIVITY_PATH,
        SETTINGS_PATH,
      ],
    );
    assert.deepEqual(
      navItemsFor("TEACHER").map((item) => item.href),
      TEACHER_PATHS,
    );
  });

  void it("places Alunos, Professores and Turmas under Pedagógico and hides empty sections", () => {
    assert.deepEqual(sectionsSummary(navSectionsFor("ADMIN")), [
      { label: null, items: ["Início", "Analytics"] },
      {
        label: PEDAGOGICAL_LABEL,
        items: ["Analytics", STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
      },
      { label: "Comercial e Pessoas", items: ["Analytics", "Colaboradores", "Leads"] },
      {
        label: "Financeiro",
        items: ["Analytics financeiro", "Contratos", "Recebíveis", "Despesas", "Parcelas a pagar"],
      },
      { label: "Sistema", items: ["Log de atividades", "Ajustes"] },
    ]);
    assert.deepEqual(
      navSectionsFor("TEACHER").map((section) => section.label),
      [null],
    );
  });

  void it("resolves the grouped page breadcrumb from current and child routes", () => {
    assert.deepEqual(navBreadcrumbFor(STUDENTS_PATH, "ADMIN"), {
      section: PEDAGOGICAL_LABEL,
      page: STUDENTS_LABEL,
    });
    assert.deepEqual(navBreadcrumbFor(`${STUDENTS_PATH}/um-id`, "ADMIN"), {
      section: PEDAGOGICAL_LABEL,
      page: STUDENTS_LABEL,
    });
    assert.deepEqual(navBreadcrumbFor(`${CLASSES_PATH}/um-id`, "ADMIN"), {
      section: PEDAGOGICAL_LABEL,
      page: "Turmas",
    });
    assert.equal(navBreadcrumbFor(STUDENTS_PATH, "TEACHER"), null);
    assert.equal(navBreadcrumbFor("/", "ADMIN"), null);
    assert.equal(matchesNavHref({ href: STUDENTS_PATH, pathname: "/alunos-inativos" }), false);
  });

  void it("sends administrators to home and preserves the teacher workspace", () => {
    assert.equal(homeHrefFor("ADMIN"), "/");
    assert.equal(homeHrefFor("SYSTEM_ADMIN"), "/");
    assert.equal(homeHrefFor("TEACHER"), "/professor");
    assert.equal(homeHrefFor("COORDINATOR"), "/");
    assert.equal(homeHrefFor("SECRETARY"), "/");
  });
});

void it("limits Financeiro to the profiles holding each class and supplies its breadcrumb", () => {
  assert.deepEqual(navBreadcrumbFor(CONTRACTS_PATH, "ADMIN"), {
    section: "Financeiro",
    page: "Contratos",
  });
  assert.deepEqual(navBreadcrumbFor(RECEIVABLES_PATH, "COORDINATOR"), {
    section: "Financeiro",
    page: "Recebíveis",
  });
  for (const role of ["SECRETARY", "TEACHER"] as const) {
    assert.equal(navBreadcrumbFor(RECEIVABLES_PATH, role), null);
  }
  assert.deepEqual(
    navItemsFor("TEACHER").map((item) => item.href),
    TEACHER_PATHS,
  );
});

void it("shows the restricted profiles only the pages their capabilities open", () => {
  assert.deepEqual(sectionsSummary(navSectionsFor("COORDINATOR")), [
    { label: null, items: ["Início", "Analytics"] },
    {
      label: PEDAGOGICAL_LABEL,
      items: ["Analytics", STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
    },
    { label: "Comercial e Pessoas", items: ["Analytics", "Leads"] },
    { label: "Financeiro", items: ["Contratos", "Recebíveis"] },
    { label: "Sistema", items: ["Ajustes"] },
  ]);
  assert.deepEqual(sectionsSummary(navSectionsFor("SECRETARY")), [
    { label: null, items: ["Início", "Analytics"] },
    {
      label: PEDAGOGICAL_LABEL,
      items: ["Analytics", STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
    },
    { label: "Comercial e Pessoas", items: ["Analytics", "Leads"] },
    { label: "Sistema", items: ["Ajustes"] },
  ]);
  assert.equal(navBreadcrumbFor("/colaboradores", "COORDINATOR"), null);
  assert.equal(navBreadcrumbFor(ACTIVITY_PATH, "COORDINATOR"), null);
  assert.equal(navBreadcrumbFor("/despesas", "COORDINATOR"), null);
});

void it("keeps school location under Ajustes for administrators without a separate menu entry", () => {
  assert.deepEqual(
    navItemsFor("SYSTEM_ADMIN").map((item) => item.href),
    [
      "/",
      "/analytics",
      "/pedagogico/analytics",
      STUDENTS_PATH,
      TEACHERS_PATH,
      CLASSES_PATH,
      CLASS_RECORDS_PATH,
      MATERIALS_PATH,
      "/comercial/analytics",
      "/colaboradores",
      LEADS_PATH,
      ANALYTICS_PATH,
      CONTRACTS_PATH,
      RECEIVABLES_PATH,
      "/despesas",
      "/parcelas-a-pagar",
      ACTIVITY_PATH,
      SETTINGS_PATH,
    ],
  );
  assert.equal(
    navItemsFor("ADMIN").some((item) => item.href === SETTINGS_PATH),
    true,
  );
  assert.equal(
    navItemsFor("ADMIN").some((item) => item.href === SCHOOL_LOCATION_PATH),
    false,
  );
  assert.equal(
    navItemsFor("SYSTEM_ADMIN").some((item) => item.href === SCHOOL_LOCATION_PATH),
    false,
  );
  assert.deepEqual(navBreadcrumbFor(SETTINGS_PATH, "SYSTEM_ADMIN"), {
    section: "Sistema",
    page: "Ajustes",
  });
});

void it("returns child pages to their authorized source and ignores foreign destinations", () => {
  assert.deepEqual(
    navReturnFor({ pathname: "/turmas/a-class", role: "ADMIN", back: "/turmas?search=C2&page=2" }),
    {
      href: "/turmas?search=C2&page=2",
      label: "Turmas",
    },
  );
  assert.deepEqual(navReturnFor({ pathname: "/turmas/a-class", role: "ADMIN", back: "/" }), {
    href: "/",
    label: "Início",
  });
  assert.deepEqual(
    navReturnFor({
      pathname: "/turmas/a-class",
      role: "ADMIN",
      back: "/professores/a-teacher?secao=turmas",
    }),
    { href: "/professores/a-teacher?secao=turmas", label: "Docente" },
  );
  assert.deepEqual(
    navReturnFor({
      pathname: "/turmas/a-class",
      role: "ADMIN",
      back: "/alunos/a-student?secao=historico",
    }),
    { href: "/alunos/a-student?secao=historico", label: "Aluno" },
  );
  assert.deepEqual(
    navReturnFor({ pathname: "/professores/a-teacher", role: "ADMIN", back: "/turmas/a-class" }),
    { href: "/turmas/a-class", label: "Turma" },
  );
  for (const back of [
    null,
    "//elsewhere.test",
    "/turmas-other",
    "/turmas/another-class",
    "https://elsewhere.test",
  ]) {
    assert.deepEqual(navReturnFor({ pathname: "/turmas/a-class", role: "ADMIN", back }), {
      href: "/turmas",
      label: "Turmas",
    });
  }
  assert.equal(navReturnFor({ pathname: "/turmas", role: "ADMIN", back: null }), null);
  assert.equal(navReturnFor({ pathname: "/turmas/a-class", role: "TEACHER", back: null }), null);
});

void it("distinguishes all four analytics destinations", () => {
  const names = new Map(
    navItemsFor("ADMIN").map((item) => [item.href, item.accessibleLabel ?? item.label]),
  );
  assert.equal(names.get("/analytics"), "Analytics · visão geral");
  assert.equal(names.get("/pedagogico/analytics"), "Analytics pedagógicos");
  assert.equal(names.get("/comercial/analytics"), "Analytics comercial");
  assert.equal(names.get("/financeiro"), "Analytics financeiro");
});
