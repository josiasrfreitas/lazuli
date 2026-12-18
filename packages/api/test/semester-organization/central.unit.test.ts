import assert from "node:assert/strict";
import { test } from "node:test";
import { defaults } from "../../src/semester-organization/central/contracts.js";
import { riskSignals } from "../../src/semester-organization/central/risk.js";
import { balanceOf } from "../../src/semester-organization/central/balance.js";
import { academicGaps } from "../../src/semester-organization/central/people.js";

void test("financial risks follow the configured mode only for current students", () => {
  const signals = {
    team: false,
    current: true,
    grade: null,
    attendance: null,
    lateInstallment: true,
    materialOverdue: true,
  };
  const limits = { ...defaults, installment: "hold" as const, material: "warn" as const };
  assert.deepEqual(riskSignals(signals, defaults), { hold: [], warn: [] });
  assert.deepEqual(riskSignals(signals, limits), {
    hold: ["Parcela atrasada"],
    warn: ["Material"],
  });
  assert.deepEqual(riskSignals({ ...signals, current: false }, limits), { hold: [], warn: [] });
  assert.deepEqual(
    riskSignals({ ...signals, team: true }, { ...limits, material: "hold", installment: "warn" }),
    { hold: ["Risco informado pela equipe", "Material"], warn: ["Parcela atrasada"] },
  );
});

void test("balance counts interim students, new entries and unprepared students once", () => {
  const unprepared = { studentId: "waiting", classId: "source" };
  const newcomer = {
    studentId: "new",
    roomId: "room",
    stageId: "stage",
    entry: { state: "ready" },
    confirmation: null,
    exit: null,
    finishing: null,
    hold: [],
    gaps: [],
  };
  const board = {
    today: "2097-04-15",
    rooms: [],
    people: [newcomer, newcomer],
    unprepared: [unprepared],
    roster: {
      initial: [unprepared],
      current: [unprepared],
      interim: [{ studentId: "gone", classId: "source" }],
    },
  };
  const scope = { semesterId: "semester" };
  const result = balanceOf(board, scope);
  assert.deepEqual(result.balance, {
    started: 1,
    left: 1,
    joined: 1,
    today: 1,
    leaving: 0,
    finishing: 0,
    movedOut: 0,
    movedIn: 0,
    fresh: 1,
    forecast: 2,
    undecided: 1,
    confirmed: 1,
  });
  assert.deepEqual(result.pendingIds, ["waiting"]);
  assert.deepEqual(result.confirmedIds, ["new"]);
  assert.equal(balanceOf({ ...board, roster: null }, scope).balance, null);
});

void test("asks for a grade or attendance only when the school records that kind in the app", () => {
  const missing = { grade: null, attendance: null };
  assert.deepEqual(academicGaps(missing, { grades: false, attendance: false }), []);
  assert.deepEqual(academicGaps(missing, { grades: false, attendance: true }), ["Sem frequência"]);
  assert.deepEqual(academicGaps(missing, { grades: true, attendance: false }), ["Sem nota"]);
  assert.deepEqual(
    academicGaps({ grade: 70, attendance: 0.9 }, { grades: true, attendance: true }),
    [],
  );
});
