import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ROLE_CAPABILITIES } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import { PENDING_GROUPS } from "../../src/features/admin-home/home-pending-rows.js";
import {
  needsAttention,
  panelGroups,
  pendingTotal,
  type PendingWorkGroup,
} from "../../src/features/inicio/pending-model.js";
import {
  hasChat,
  PREVIEW_PROFILES,
  PREVIEW_ROLE,
  readsMatchShownRole,
  shownRole,
  suggestionsFor,
} from "../../src/features/inicio/profile.js";

const TODAY = "2026-12-14";

function modules(role: StaffRole): string[] {
  return [...new Set(suggestionsFor(role).map((suggestion) => suggestion.module))];
}

void describe("Início suggestions per profile", () => {
  void it("gives Administração every suggestion, pedagogical and financial", () => {
    for (const role of ["SYSTEM_ADMIN", "ADMIN"] as const) {
      assert.equal(suggestionsFor(role).length, 4);
      assert.deepEqual(modules(role), ["aula", "financeiro"]);
    }
  });

  void it("gives Coordenação only the financial question its receivables access answers", () => {
    const financial = suggestionsFor("COORDINATOR").filter((item) => item.module === "financeiro");
    assert.deepEqual(
      financial.map((item) => item.requires),
      ["contracts-receivables"],
    );
  });

  void it("gives Secretaria no financial suggestion at all", () => {
    assert.deepEqual(modules("SECRETARY"), ["aula"]);
    assert.ok(suggestionsFor("SECRETARY").every((item) => item.requires === null));
  });
});

void describe("Início profile preview", () => {
  void it("maps the chat's simulated profiles onto the roles the server applies", () => {
    assert.deepEqual(PREVIEW_ROLE, {
      dev: "SYSTEM_ADMIN",
      admin: "ADMIN",
      "restricted-admin": "COORDINATOR",
      operations: "SECRETARY",
    });
  });

  void it("applies a preview only for a SYSTEM_ADMIN, and never above that person's role", () => {
    assert.equal(shownRole("SYSTEM_ADMIN", "operations"), "SECRETARY");
    for (const role of ["ADMIN", "COORDINATOR", "SECRETARY"] as const)
      for (const preview of PREVIEW_PROFILES) assert.equal(shownRole(role, preview), role);
    for (const preview of PREVIEW_PROFILES) {
      const shown = ROLE_CAPABILITIES[shownRole("SYSTEM_ADMIN", preview)];
      assert.ok(shown.every((capability) => ROLE_CAPABILITIES.SYSTEM_ADMIN.includes(capability)));
    }
  });

  void it("loads other reads only where the shown role holds the person's own capabilities", () => {
    assert.equal(readsMatchShownRole("SYSTEM_ADMIN", "dev"), true);
    assert.equal(readsMatchShownRole("SYSTEM_ADMIN", "admin"), true);
    assert.equal(readsMatchShownRole("SYSTEM_ADMIN", "restricted-admin"), false);
    assert.equal(readsMatchShownRole("SYSTEM_ADMIN", "operations"), false);
    // Anyone else's preview is ignored, so their own reads are always exact.
    assert.equal(readsMatchShownRole("SECRETARY", "admin"), true);
  });

  void it("takes the chat away on request but never gives it to someone the server refuses", () => {
    assert.equal(hasChat({ admitted: true, previewWithChat: true }), true);
    assert.equal(hasChat({ admitted: true, previewWithChat: false }), false);
    assert.equal(hasChat({ admitted: false, previewWithChat: true }), false);
  });
});

const occurrence = {
  id: "occ-1",
  title: "Aluno Fictício",
  detail: "Aberta · Combinados",
  date: "2026-12-01",
  action: { kind: "link", href: "/alunos/aluno-1?secao=acompanhamento" },
} as const;

const GROUPS: PendingWorkGroup[] = [
  { key: "occurrences", count: 9, items: [occurrence], hasMore: true },
  { key: "documents", count: 0, items: [], hasMore: false },
  {
    key: "lessons",
    count: 1,
    hasMore: false,
    items: [
      {
        id: "lesson-1",
        classId: "class-1",
        className: "Turma Fictícia",
        date: "2026-12-10",
        startTime: "10:00",
        endTime: "11:00",
        ageDays: 4,
        priority: "low",
        missing: ["chamada"],
        teacherId: "teacher-1",
        teacherName: "Docente Fictício",
      },
    ],
  },
  {
    key: "formation",
    count: 1,
    hasMore: false,
    items: [{ id: "plan-1", name: "Plano Fictício", semesterId: "sem-1" }],
  },
  {
    key: "overdue",
    count: 1,
    hasMore: false,
    items: [
      {
        contractId: "contract-1",
        studentId: "student-1",
        studentName: "Pagador Fictício",
        installmentCount: 2,
        balanceCents: 50_000,
        overdueDays: 95,
      },
    ],
  },
];

void describe("Início Pendências panel", () => {
  const groups = panelGroups(GROUPS, TODAY);

  void it("keeps the current Início's order and drops empty groups", () => {
    const order = PENDING_GROUPS.map((meta) => meta.id);
    const ids = groups.map((group) => group.meta.id);
    assert.deepEqual(ids, ["overdue", "occurrences", "formation", "lessons"]);
    assert.deepEqual(
      ids,
      order.filter((id) => ids.includes(id)),
    );
  });

  function group(id: string): (typeof groups)[number] {
    const found = groups.find((candidate) => candidate.meta.id === id);
    assert.ok(found, id);
    return found;
  }

  void it("leads each case to where it is solved", () => {
    assert.equal(group("occurrences").rows[0]!.href, occurrence.action.href);
    assert.equal(
      group("lessons").rows[0]!.href,
      "/turmas/class-1?secao=aulas&aula=lesson-1&voltar=%2F",
    );
    assert.equal(group("overdue").rows[0]!.href, "/alunos/student-1?secao=financeiro&voltar=%2F");
    assert.equal(group("formation").rows[0]!.href, "/turmas/formacao?semestre=sem-1&turma=plan-1");
  });

  void it("counts every case the server reports, not only the preview", () => {
    assert.equal(pendingTotal(groups), 12);
    assert.equal(group("occurrences").hasMore, true);
  });

  void it("knows where the rest of each group comes from and what a whole overdue group owes", () => {
    assert.deepEqual(group("occurrences").source, {
      type: "pages",
      kind: "occurrences",
      today: TODAY,
    });
    assert.deepEqual(group("formation").source, { type: "formation", semesterId: "sem-1" });
    assert.deepEqual(group("lessons").source, { type: "lessons" });
    assert.equal(group("overdue").balanceCents, 50_000);
  });

  void it("lights the gold mark only for a group that needs attention now", () => {
    assert.equal(group("overdue").tone, "critical");
    assert.equal(needsAttention(groups), true);
    const calm = groups.filter((candidate) => candidate.meta.id === "formation");
    assert.equal(needsAttention(calm), false);
  });
});

void it("maps every starting question to an offered item of the real chat listing", async () => {
  const { createCatalogClientForRequest } = await import("@lazuli/api");
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const catalog = createCatalogClientForRequest(
      {
        db: {} as import("@lazuli/api").Context["db"],
        staffUser: {
          role,
          id: "fixture",
          isEnabled: true,
          name: "Fixture",
          email: "fixture@example.test",
        },
      },
      "chat",
    );
    const offered = new Set(catalog.list("model").items.map((item) => item.key));
    const revenue = role === "ADMIN" || role === "SYSTEM_ADMIN";
    assert.equal(offered.has("receita_mensal"), revenue);
    assert.equal(
      suggestionsFor(role).some((item) => item.item === "receita_mensal"),
      revenue,
    );
    for (const suggestion of suggestionsFor(role))
      assert.ok(offered.has(suggestion.item), role + " " + suggestion.question);
  }
});

void it("translates the school prompt and the restored chart notice", async () => {
  const { translate } = await import("../../src/i18n/english.js");
  const { elementsCopy } = await import("../../src/features/chat-elements/copy.js");
  const { default: copyPt } = await import("../../src/i18n/pt.js");
  assert.equal(translate(elementsCopy.promptPlaceholder), "Ask about the school");
  assert.equal(translate(copyPt.chatAskAgain), "Ask again to see the chart.");
});
