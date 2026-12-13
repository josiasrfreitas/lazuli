import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { StudentPendingFacts } from "@lazuli/validators";

import {
  pendingLayout,
  studentPendingKindsFor,
  withoutFinanceColumn,
} from "../../src/features/students/pending-columns.js";
import { pendingCellVm, pendingChip } from "../../src/features/students/pending-facts-vm.js";
import {
  departureTone,
  documentsTone,
  healthTone,
  occurrenceTone,
  renewalTone,
  tier,
  URGENCY_LIMITS,
} from "../../src/lib/pending-urgency.js";

const ids = (layout: ReturnType<typeof pendingLayout>): string[] =>
  layout.columns.map((column) => column.id);

void describe("students pending column composition", () => {
  void it("keeps the regular listing without a pending filter", () => {
    assert.deepEqual(ids(pendingLayout([], "any")), [
      "student",
      "class",
      "teacher",
      "score",
      "attendance",
      "finance",
    ]);
  });

  void it("gives a single pending its dedicated columns", () => {
    assert.deepEqual(ids(pendingLayout(["class"], "any")), [
      "student",
      "registered",
      "classWaiting",
      "score",
      "finance",
    ]);
    assert.deepEqual(ids(pendingLayout(["overdue"], "any")), [
      "student",
      "class",
      "overdueBalance",
      "overdueDays",
      "overdueInstallments",
      "score",
      "attendance",
    ]);
    assert.deepEqual(ids(pendingLayout(["documents"], "all")), ["student", "class", "documents"]);
  });

  void it("uses the named layouts for operational pairs in either order", () => {
    const onboarding = pendingLayout(["contract", "class"], "any");
    assert.equal(onboarding.name, "onboarding");
    assert.deepEqual(ids(onboarding), [
      "student",
      "registered",
      "onboardingWaiting",
      "onboardingMissing",
    ]);
    const risk = pendingLayout(["renewals", "overdue"], "any");
    assert.equal(risk.name, "renewalRisk");
    assert.equal(ids(risk).at(-1), "pendings");
    assert.ok(!ids(pendingLayout(["renewals", "overdue"], "all")).includes("pendings"));
    assert.equal(pendingLayout(["occurrences", "health"], "all").name, "pedagogicalFollowUp");
  });

  void it("hides a base column in 'any' only when both pendings hide it", () => {
    // class hides class/teacher/attendance; documents hides teacher/score/attendance/finance.
    assert.deepEqual(ids(pendingLayout(["class", "documents"], "any")), [
      "student",
      "class",
      "classWaiting",
      "documents",
      "score",
      "finance",
      "pendings",
    ]);
  });

  void it("lets the overdue facts replace Financeiro in every composition", () => {
    // class keeps finance and documents hides it, but overdue's balance supersedes it.
    assert.ok(!ids(pendingLayout(["class", "overdue"], "any")).includes("finance"));
    assert.ok(ids(pendingLayout(["class", "materials"], "any")).includes("finance"));
  });

  void it("hides a base column in 'all' when either pending hides it", () => {
    assert.deepEqual(ids(pendingLayout(["class", "documents"], "all")), [
      "student",
      "classWaiting",
      "documents",
    ]);
  });

  void it("falls back to the base columns plus chips for three or more pendings", () => {
    const generic = pendingLayout(["class", "overdue", "health"], "all");
    assert.equal(generic.name, "generic");
    assert.deepEqual(ids(generic), [
      "student",
      "class",
      "teacher",
      "score",
      "attendance",
      "finance",
      "pendings",
    ]);
  });

  void it("shows the target semester and the wait for placements without a class", () => {
    assert.deepEqual(ids(pendingLayout(["nextClass"], "any")), [
      "student",
      "class",
      "nextClassSemester",
      "nextClassWaiting",
    ]);
  });

  void it("changes the layout key whenever the visible columns change", () => {
    const any = pendingLayout(["class", "documents"], "any").key;
    assert.notEqual(any, pendingLayout(["class", "documents"], "all").key);
    assert.equal(any, pendingLayout(["documents", "class"], "any").key);
  });
});

void describe("students pending urgency", () => {
  void it("uses the home pending tier bounds", () => {
    assert.equal(tier(89, URGENCY_LIMITS.overdue), "attention");
    assert.equal(tier(90, URGENCY_LIMITS.overdue), "critical");
    assert.equal(tier(7, URGENCY_LIMITS.overdue), "info");
    assert.equal(tier(6, URGENCY_LIMITS.classWaiting), "calm");
    assert.equal(tier(7, URGENCY_LIMITS.classWaiting), "info");
    assert.equal(renewalTone(7), "attention");
    assert.equal(renewalTone(8), "info");
    assert.equal(renewalTone(31), "calm");
    assert.equal(tier(20, URGENCY_LIMITS.classWaiting), "info");
    assert.equal(tier(21, URGENCY_LIMITS.classWaiting), "attention");
    assert.equal(tier(45, URGENCY_LIMITS.classWaiting), "critical");
  });

  void it("keeps gold for work that is late or due now", () => {
    assert.equal(healthTone({ score: 49, observing: false }), "critical");
    assert.equal(healthTone({ score: 55, observing: false }), "info");
    assert.equal(occurrenceTone({ oldestOpen: true, oldestDays: 7 }), "critical");
    assert.equal(occurrenceTone({ oldestOpen: true, oldestDays: 6 }), "info");
    assert.equal(occurrenceTone({ oldestOpen: false, oldestDays: 30 }), "attention");
    assert.equal(occurrenceTone({ oldestOpen: false, oldestDays: 29 }), "info");
    assert.equal(departureTone(-1), "critical");
    assert.equal(departureTone(14), "attention");
    assert.equal(departureTone(15), "info");
    assert.equal(departureTone(null), "attention");
    assert.equal(documentsTone(3), "info");
    assert.equal(documentsTone(0), "calm");
  });

  void it("renders facts and an em dash when the student lacks the pending", () => {
    const facts: StudentPendingFacts = {
      overdue: { balanceCents: 45_000, maxOverdueDays: 95, installmentCount: 3 },
      documents: { missing: ["student", "photo"] },
    };
    assert.deepEqual(pendingCellVm({ column: "overdueDays", facts, kinds: [] }), {
      kind: "text",
      label: "95 dias",
      tone: "critical",
      numeric: true,
    });
    assert.deepEqual(pendingCellVm({ column: "documents", facts, kinds: [] }), {
      kind: "badges",
      badges: [
        { label: "Identidade", tone: "info" },
        { label: "Foto", tone: "info" },
      ],
    });
    assert.deepEqual(pendingCellVm({ column: "renewalEnd", facts, kinds: [] }), {
      kind: "text",
      label: "—",
      tone: "empty",
    });
    assert.equal(pendingChip("renewals", facts), null);
    const nextClass: StudentPendingFacts = {
      nextClass: {
        semesterName: "2027.1",
        semesterStartOn: "2027-02-01",
        mode: "ADVANCE",
        stageName: "Teens 4",
        recordedOn: "2026-11-01",
        waitingDays: 15,
      },
    };
    assert.deepEqual(pendingCellVm({ column: "nextClassSemester", facts: nextClass, kinds: [] }), {
      kind: "text",
      label: "2027.1",
      detail: "Avançar estágio · Teens 4",
      tone: "plain",
    });
    assert.deepEqual(pendingCellVm({ column: "nextClassWaiting", facts: nextClass, kinds: [] }), {
      kind: "text",
      label: "há 15 dias",
      detail: "em 01/11/2026",
      tone: "info",
    });
    assert.deepEqual(
      pendingCellVm({ column: "pendings", facts, kinds: ["overdue", "renewals", "documents"] }),
      {
        kind: "badges",
        badges: [
          { label: "Atraso 95 d", tone: "critical" },
          { label: "Anexos (2)", tone: "info" },
        ],
      },
    );
  });
});

void describe("students list without contracts and receivables", () => {
  void it("drops the finance column and keeps the layout key distinct", () => {
    const regular = pendingLayout([], "any");
    const restricted = withoutFinanceColumn(regular);
    assert.deepEqual(ids(restricted), ["student", "class", "teacher", "score", "attendance"]);
    assert.notEqual(restricted.key, regular.key);
    const occurrences = pendingLayout(["occurrences"], "any");
    assert.equal(ids(withoutFinanceColumn(occurrences)).includes("finance"), false);
  });

  void it("offers no finance pending to a profile the API would refuse", () => {
    const restricted = studentPendingKindsFor(false);
    for (const kind of ["materials", "renewals", "overdue"] as const)
      assert.equal(restricted.includes(kind), false, kind);
    assert.ok(restricted.includes("contract"));
    assert.ok(restricted.includes("occurrences"));
    assert.deepEqual(
      studentPendingKindsFor(true).filter((kind) => !restricted.includes(kind)),
      ["materials", "renewals", "overdue"],
    );
  });
});
