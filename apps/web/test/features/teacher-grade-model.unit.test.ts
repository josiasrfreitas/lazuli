import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Assessment } from "../../src/features/assessments/shared.js";
import {
  classAverage,
  currentScore,
  parseScore,
  planBatch,
  slotBlocker,
  type BatchSlot,
} from "../../src/features/assessments/teacher/grade-model.js";

type Grade = Assessment["grades"][number];
type Result = Assessment["results"][number];

function grade(
  phase: Grade["phase"],
  value: number | { score: number; assessedOn: string },
): Grade {
  const { score, assessedOn } =
    typeof value === "number" ? { score: value, assessedOn: "2026-08-04" } : value;
  return {
    phase,
    competence: "ORAL",
    score,
    assessedOn,
    reason: phase === "RECOVERY" ? "Prova oral refeita" : null,
    recordedBy: "Renata",
    updatedAt: new Date("2026-08-04T12:00:00.000Z"),
  };
}

function result([blockOne, blockTwo, recovery = null]: [
  number | null,
  number | null,
  (number | null)?,
]): Result {
  const average = blockOne !== null && blockTwo !== null ? (blockOne + blockTwo) / 2 : null;
  const effective = recovery ?? average;
  return {
    competence: "ORAL",
    blockOne,
    blockTwo,
    average,
    recovery,
    effective,
    passed: effective === null ? null : effective >= 60,
  };
}

function row(progressId: string, extra: Partial<Assessment> = {}): Assessment {
  return {
    progressId,
    version: 3,
    grades: [],
    results: [],
    observations: [],
    confirmedAt: null,
    ...extra,
  } as Assessment;
}

const unitOne: BatchSlot = { phase: "BLOCK_ONE", competence: "ORAL" };
const recovery: BatchSlot = { phase: "RECOVERY", competence: "ORAL" };
const base = { assessedOn: "2026-12-07", recoveryReason: "", correctionReason: "" };

void describe("teacher grade figures", () => {
  void it("reads a partial mean until both units exist, then the result recovery replaces", () => {
    assert.deepEqual(currentScore(result([70, null])), { value: 70, partial: true });
    assert.deepEqual(currentScore(result([50, 60])), { value: 55, partial: false });
    assert.deepEqual(currentScore(result([50, 60, 72])), { value: 72, partial: false });
    assert.deepEqual(currentScore(), { value: null, partial: false });
  });

  void it("averages only the students who already have a figure", () => {
    const rows = [
      row("a", { results: [result([80, 90])] }),
      row("b", { results: [result([null, null])] }),
    ];
    assert.equal(classAverage(rows), 85);
  });

  void it("accepts Brazilian decimals and explains every refusal in Portuguese", () => {
    assert.deepEqual(parseScore("72,5"), { value: 72.5, error: null });
    assert.deepEqual(parseScore(" 100 "), { value: 100, error: null });
    assert.deepEqual(parseScore(""), { value: null, error: null });
    assert.equal(parseScore("100,1").error, "A nota vai de 0 a 100.");
    assert.equal(parseScore("101").error, "A nota vai de 0 a 100.");
    assert.equal(parseScore("7,25").error, "Use números de 0 a 100, com até uma casa decimal.");
    assert.equal(parseScore("-3").error, "Use números de 0 a 100, com até uma casa decimal.");
  });
});

void describe("class-wide entry plan", () => {
  void it("saves only changed students, with the batch date for new scores", () => {
    const plan = planBatch({
      ...base,
      rows: [row("new"), row("same", { grades: [grade("BLOCK_ONE", 70)] })],
      drafts: {
        new: { score: "64,5", notes: " Melhorou a pronúncia " },
        same: { score: "70", notes: "" },
      },
      slot: unitOne,
    });
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.ok && plan.entries, [
      {
        progressId: "new",
        version: 3,
        grades: [
          {
            phase: "BLOCK_ONE",
            competence: "ORAL",
            score: 64.5,
            assessedOn: "2026-12-07",
            reason: null,
            notes: "Melhorou a pronúncia",
          },
        ],
      },
    ]);
  });

  void it("keeps the original assessment date when a recorded score is corrected", () => {
    const plan = planBatch({
      ...base,
      rows: [
        row("corrected", {
          grades: [
            grade("BLOCK_ONE", { score: 70, assessedOn: "2026-08-04" }),
            grade("BLOCK_TWO", { score: 75, assessedOn: "2026-10-01" }),
          ],
        }),
      ],
      drafts: { corrected: { score: "72", notes: "" } },
      slot: unitOne,
    });
    assert.equal(plan.ok && plan.entries[0]?.grades[0]?.assessedOn, "2026-08-04");
  });

  void it("reports each student's problem instead of saving a partial class", () => {
    const plan = planBatch({
      ...base,
      rows: [
        row("typo"),
        row("cleared", { grades: [grade("BLOCK_ONE", 70)] }),
        row("confirmed", {
          grades: [grade("BLOCK_ONE", 70)],
          confirmedAt: new Date("2026-11-30T12:00:00.000Z"),
        }),
        row("fine"),
      ],
      drafts: {
        typo: { score: "7,25", notes: "" },
        cleared: { score: "", notes: "" },
        confirmed: { score: "80", notes: "" },
        fine: { score: "90", notes: "" },
      },
      slot: unitOne,
    });
    assert.deepEqual(plan.ok ? [] : plan.errors.map((error) => error.progressId), [
      "typo",
      "cleared",
      "confirmed",
    ]);
  });

  void it("sends the correction reason with confirmed changes", () => {
    const plan = planBatch({
      ...base,
      correctionReason: " Erro de digitação ",
      rows: [
        row("confirmed", {
          grades: [grade("BLOCK_ONE", 70)],
          confirmedAt: new Date("2026-11-30T12:00:00.000Z"),
        }),
      ],
      drafts: { confirmed: { score: "80", notes: "" } },
      slot: unitOne,
    });
    assert.equal(plan.ok && plan.entries[0]?.correctionReason, "Erro de digitação");
  });

  void it("asks what recovery was done and blocks students without both units", () => {
    const ready = row("ready", { grades: [grade("BLOCK_ONE", 40), grade("BLOCK_TWO", 50)] });
    const early = row("early", { grades: [grade("BLOCK_ONE", 40)] });
    assert.equal(slotBlocker(ready, recovery), null);
    assert.equal(slotBlocker(early, recovery), "Registre as duas unidades antes da recuperação.");
    const missing = planBatch({
      ...base,
      rows: [ready],
      drafts: { ready: { score: "65", notes: "" } },
      slot: recovery,
    });
    assert.deepEqual(missing.ok ? [] : missing.errors, [
      { progressId: "ready", message: "Descreva a recuperação realizada." },
    ]);
    const done = planBatch({
      ...base,
      recoveryReason: "Nova prova oral",
      rows: [ready],
      drafts: { ready: { score: "65", notes: "" } },
      slot: recovery,
    });
    assert.equal(done.ok && done.entries[0]?.grades[0]?.reason, "Nova prova oral");
  });
});
