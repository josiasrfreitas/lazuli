import assert from "node:assert/strict";
import { describe, it } from "node:test";

import copyPt from "../../../src/i18n/pt";
import {
  mayPostpone,
  mayWithdraw,
  publicationOf,
  queueOf,
  servesLead,
  type ClassPlan,
  type Lead,
  type OrganizationBoard,
  type Placement,
  type Publication,
} from "../../../src/features/renewal-central/formation";
import { entersToday, pendingTexts } from "../../../src/features/renewal-central/publish";
import { recordsOf, tasksOf } from "../../../src/features/renewal-central/person-menu";
import { choicesOf } from "../../../src/features/renewal-central/semester-switch";

const day = (date: string): Date => new Date(`${date}T00:00:00.000Z`);

const plan = (values: Partial<ClassPlan> = {}): ClassPlan =>
  ({
    id: "room",
    active: true,
    scheduleType: "REGULAR",
    format: "IN_PERSON",
    sharedStageId: "e2",
    teacherReady: true,
    startsOn: null,
    ...values,
  }) as ClassPlan;

const placement = (values: Partial<Placement> = {}): Placement =>
  ({
    id: "someone",
    planId: "room",
    stageId: "e2",
    stageCode: "E2",
    mode: "CONTINUE",
    effectiveDate: day("2027-02-12"),
    blockers: [],
    warnings: [],
    publishedAt: null,
    declinedAt: null,
    entryActionId: null,
    entryStatus: null,
    enrollmentId: null,
    ...values,
  }) as Placement;

const lead = (values: Partial<Lead> = {}): Lead =>
  ({
    allocationPlanId: null,
    stageId: "e2",
    stage: { internalCode: "E2" },
    scheduleType: null,
    format: null,
    ...values,
  }) as Lead;

const semester: Partial<OrganizationBoard["semester"]> = {
  startDate: day("2027-02-12"),
  endDate: day("2027-06-30"),
};
const board = (placements: Placement[], waitingLeads: Lead[] = []): OrganizationBoard => {
  const values: Partial<OrganizationBoard> = {
    semester: semester as OrganizationBoard["semester"],
    plans: [plan()],
    placements,
    waitingLeads,
  };
  return values as OrganizationBoard;
};

const published = (values: Partial<Placement> = {}): Placement =>
  placement({
    publishedAt: day("2026-12-18"),
    entryActionId: "entry",
    entryStatus: "SCHEDULED",
    ...values,
  });

void describe("the queue of the class setup", () => {
  void it("keeps only who still waits, by stage, with leads apart from students", () => {
    const queue = queueOf(
      board(
        [
          placement({ id: "waiting", planId: null }),
          placement({ id: "seated" }),
          placement({ id: "gone", planId: null, declinedAt: day("2026-12-01") }),
        ],
        [
          lead(),
          lead({ allocationPlanId: "room" }),
          lead({ stageId: "e1", stage: { internalCode: "E1" } as Lead["stage"] }),
        ],
      ),
    );
    assert.deepEqual(
      queue.map(({ stageCode, rows, leads }) => [stageCode, rows.length, leads.length]),
      [
        ["E1", 0, 1],
        ["E2", 1, 1],
      ],
    );
  });

  void it("offers a lead only the classes that serve what they asked for", () => {
    assert.equal(servesLead(lead(), plan()), true);
    assert.equal(servesLead(lead({ format: "ONLINE" }), plan()), false);
    assert.equal(servesLead(lead(), plan({ sharedStageId: "e1" })), false);
    assert.equal(servesLead(lead(), plan({ active: false })), false);
  });
});

const publication = (
  rows: Placement[],
  { today = "2026-12-18", ...values }: Partial<ClassPlan> & { today?: string } = {},
): Publication => publicationOf(plan(values), { formation: board(rows), today });

const tasks = (row: Placement, today = "2026-12-18"): ReturnType<typeof tasksOf> =>
  tasksOf(row, { formation: board([row]), today });

const period = (
  id: string,
  [start, end]: [string, string],
): Parameters<typeof choicesOf>[0][0] => ({
  id,
  name: id,
  startDate: day(start),
  endDate: day(end),
});

void describe("publishing a class", () => {
  void it("lets who has no contract in, and names them before the last click", () => {
    const warnings = ["Sem contrato vigente"];
    const { ready, held } = publication([
      placement({ id: "covered", studentName: "Com contrato" }),
      placement({ id: "pending", studentName: "Sem contrato", warnings }),
    ]);
    assert.equal(ready.length, 2);
    assert.equal(held, 0);
    assert.deepEqual(pendingTexts(ready), ["1 aluno entra com o contrato pendente: Sem contrato."]);
    assert.deepEqual(pendingTexts(ready.slice(0, 1)), []);
    const many = ["A", "B", "C", "D", "E"].map((studentName) =>
      placement({ studentName, warnings }),
    );
    assert.match(pendingTexts(many).join("\n"), /^5 alunos .*A, B, C .*2/u);
  });

  void it("lets who has no book in, and never says that the contract is what they lack", () => {
    const book = "Material sem compra registrada";
    const { ready, held, obstacles } = publication([
      placement({ id: "book", studentName: "Ana", warnings: [book] }),
      placement({ id: "both", studentName: "Bia", warnings: ["Sem contrato vigente", book] }),
    ]);
    assert.equal(ready.length, 2);
    assert.equal(held, 0);
    assert.deepEqual(obstacles, []);
    assert.deepEqual(pendingTexts(ready), [
      "1 aluno entra com o contrato pendente: Bia.",
      "2 alunos entram com o livro pendente: Ana, Bia.",
    ]);
  });

  void it("separates who is ready from who is held, in plain words", () => {
    const result = publication([
      placement({ id: "ready" }),
      placement({ id: "held", blockers: ["Frequência baixa"] }),
      published({ id: "already" }),
    ]);
    assert.deepEqual(
      result.ready.map(({ id }) => id),
      ["ready"],
    );
    assert.equal(result.held, 1);
    assert.deepEqual(
      result.obstacles.map(({ reason }) => reason),
      ["Frequência baixa"],
    );
  });

  void it("says once that the class lacks a teacher, without naming anyone", () => {
    const { obstacles, ready } = publication(
      [placement({ blockers: ["Docente pendente na data de entrada"] })],
      { teacherReady: false },
    );
    assert.equal(ready.length, 0);
    assert.deepEqual(obstacles, [{ reason: copyPt.renewalBlockTeacher, rows: [], late: false }]);
  });

  void it("holds an entry date that has passed", () => {
    const { obstacles, ready } = publication([placement()], { today: "2027-03-01" });
    assert.equal(ready.length, 0);
    assert.equal(obstacles[0]?.late, true);
  });
});

void describe("going back on a publication", () => {
  const before = "2026-12-18";
  const after = "2027-03-01";

  void it("is possible only while the entry is scheduled", () => {
    const row = published();
    assert.equal(mayWithdraw(row, { formation: board([row]), today: before }), true);
    assert.equal(mayWithdraw(row, { formation: board([row]), today: after }), false);
    assert.equal(mayPostpone(plan(), { formation: board([row]), today: before }), true);
    const inClass = published({ entryStatus: "APPLIED" as Placement["entryStatus"] });
    assert.equal(mayPostpone(plan(), { formation: board([inClass]), today: before }), false);
  });

  void it("offers each person only what the server accepts", () => {
    assert.deepEqual(tasks(placement()), ["proposal", "date"]);
    assert.deepEqual(tasks(published()), ["move", "withdraw", "decline"]);
    assert.deepEqual(tasks(published({ declinedAt: day("2026-12-18") })), []);
    assert.deepEqual(tasks(published(), "2027-07-01"), []);
  });
});

void it("warns before publishing only when someone enters today", () => {
  const rows = [placement({ effectiveDate: day("2027-03-01") })];
  const on = (today: string): boolean => entersToday(rows, { formation: board(rows), today });
  assert.equal(on("2027-02-28"), false);
  assert.equal(on("2027-03-01"), true);
});

void it("records an intervention only for a signal, and solves the impediment there is", () => {
  const signal = { continuity: "STAY", exitRiskActive: false, attentionNote: null } as const;
  assert.deepEqual(recordsOf(placement(signal)), ["schedule"]);
  assert.deepEqual(recordsOf(placement({ ...signal, exitRiskActive: true })), [
    "intervention",
    "schedule",
  ]);
  assert.deepEqual(recordsOf(placement({ ...signal, attentionNote: "Novo turno." })), [
    "intervention",
    "unblock",
  ]);
  assert.deepEqual(recordsOf(placement({ ...signal, declinedAt: day("2026-12-18") })), []);
});

void it("switches between the current semester, the next one and the one on screen", () => {
  const periods = [
    period("2027.2", ["2027-08-01", "2027-12-20"]),
    period("2027.1", ["2027-02-12", "2027-06-30"]),
    period("2026.2", ["2026-08-01", "2026-12-20"]),
    period("2026.1", ["2026-02-01", "2026-06-30"]),
  ];
  const ids = (shown: string): string[] =>
    choicesOf(periods, { today: "2026-12-18", shown }).map(({ id }) => id);
  assert.deepEqual(ids("2027.1"), ["2026.2", "2027.1"]);
  assert.deepEqual(ids("2026.1"), ["2026.1", "2026.2", "2027.1"]);
});
