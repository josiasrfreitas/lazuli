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
const CLASSES_PATH = "/turmas";
const RENEWAL_PATH = "/turmas/rematricula";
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
        STUDENTS_PATH,
        TEACHERS_PATH,
        CLASSES_PATH,
        CLASS_RECORDS_PATH,
        MATERIALS_PATH,
        "/colaboradores",
        LEADS_PATH,
        CONTRACTS_PATH,
        RECEIVABLES_PATH,
        "/despesas",
        "/parcelas-a-pagar",
        ACTIVITY_PATH,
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
        items: [STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
      },
      { label: "Comercial e Pessoas", items: ["Colaboradores", "Leads"] },
      {
        label: "Financeiro",
        items: ["Contratos", "Recebíveis", "Despesas", "Parcelas a pagar"],
      },
      { label: "Sistema", items: ["Log de atividades"] },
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

  void it("marks only Rematrícula on its pages, which live under /turmas", () => {
    for (const pathname of [RENEWAL_PATH, `${RENEWAL_PATH}/turma/um-id`]) {
      assert.equal(matchesNavHref({ href: CLASSES_PATH, pathname }), false);
      assert.equal(matchesNavHref({ href: RENEWAL_PATH, pathname }), true);
    }
    assert.equal(matchesNavHref({ href: CLASSES_PATH, pathname: "/turmas/formacao" }), true);
    const back = `${RENEWAL_PATH}/pessoa/um-id?filtro=atencao`;
    const profile = { pathname: "/alunos/um-id", back };
    assert.deepEqual(navReturnFor({ ...profile, role: "SYSTEM_ADMIN" }), {
      href: back,
      label: "Rematrícula",
    });
    assert.deepEqual(navReturnFor({ ...profile, role: "ADMIN" }), {
      href: STUDENTS_PATH,
      label: STUDENTS_LABEL,
    });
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
      items: [STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
    },
    { label: "Comercial e Pessoas", items: ["Leads"] },
    { label: "Financeiro", items: ["Contratos", "Recebíveis"] },
  ]);
  assert.deepEqual(sectionsSummary(navSectionsFor("SECRETARY")), [
    { label: null, items: ["Início", "Analytics"] },
    {
      label: PEDAGOGICAL_LABEL,
      items: [STUDENTS_LABEL, "Docentes", "Turmas", "Agenda", "Estágios"],
    },
    { label: "Comercial e Pessoas", items: ["Leads"] },
  ]);
  assert.equal(navBreadcrumbFor("/colaboradores", "COORDINATOR"), null);
  assert.equal(navBreadcrumbFor(ACTIVITY_PATH, "COORDINATOR"), null);
  assert.equal(navBreadcrumbFor("/despesas", "COORDINATOR"), null);
});

void it("leaves Ajustes and the school location out of the menu: they open from the account menu", () => {
  assert.deepEqual(
    navItemsFor("SYSTEM_ADMIN").map((item) => item.href),
    [
      "/",
      "/analytics",
      STUDENTS_PATH,
      TEACHERS_PATH,
      CLASSES_PATH,
      RENEWAL_PATH,
      CLASS_RECORDS_PATH,
      MATERIALS_PATH,
      "/colaboradores",
      LEADS_PATH,
      CONTRACTS_PATH,
      RECEIVABLES_PATH,
      "/despesas",
      "/parcelas-a-pagar",
      ACTIVITY_PATH,
    ],
  );
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const hrefs = new Set(navItemsFor(role).map((item) => item.href));
    for (const closed of [SETTINGS_PATH, SCHOOL_LOCATION_PATH])
      assert.equal(hrefs.has(closed), false, `${role} ${closed}`);
  }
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

void it("offers one Analytics entry, beside Início, to every administrative profile", () => {
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"] as const) {
    const hrefs = navItemsFor(role).map((item) => item.href);
    assert.deepEqual(hrefs.slice(0, 2), ["/", "/analytics"], role);
    assert.equal(hrefs.filter((href) => href.includes("analytics")).length, 1, role);
    for (const former of ["/pedagogico/analytics", "/comercial/analytics", "/financeiro"])
      assert.equal(hrefs.includes(former), false, `${role} ${former}`);
  }
  assert.equal(
    navItemsFor("TEACHER").some((item) => item.href === "/analytics"),
    false,
  );
});
