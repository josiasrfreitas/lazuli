import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import {
  assessmentCaller,
  assessmentConfig,
  assessmentFixture,
  ASSESSMENT_DATE,
} from "../support/assessments.js";
import { createStudentFor, registerDbLifecycle } from "../support/enrollment/fixtures.js";

registerDbLifecycle(assessmentConfig);

async function classmate(fixture: { classId: string; stageId: string }): Promise<string> {
  const student = await createStudentFor(assessmentConfig, { suffix: "Classmate" });
  const created = await assessmentCaller().enrollment.create({
    studentId: student.id,
    classId: fixture.classId,
    stageId: fixture.stageId,
  });
  return created.progress.id;
}

const oral = (
  score: number,
): {
  phase: "BLOCK_ONE";
  competence: "ORAL";
  score: number;
  assessedOn: typeof ASSESSMENT_DATE;
  reason: null;
} => ({
  phase: "BLOCK_ONE" as const,
  competence: "ORAL" as const,
  score,
  assessedOn: ASSESSMENT_DATE,
  reason: null,
});

void it("saves each student on its own and reports a refused student without discarding the others", async () => {
  const fixture = await assessmentFixture();
  const second = await classmate(fixture);
  const caller = assessmentCaller();
  const results = await caller.assessments.saveBatch({
    entries: [
      {
        progressId: fixture.progressId,
        version: 0,
        grades: [{ ...oral(72.5), notes: "Boa fala" }],
      },
      {
        progressId: second,
        version: 0,
        grades: [
          {
            phase: "RECOVERY",
            competence: "ORAL",
            score: 70,
            assessedOn: ASSESSMENT_DATE,
            reason: "Nova prova oral",
          },
        ],
      },
    ],
  });
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], {
    progressId: fixture.progressId,
    ok: true,
    version: 1,
    status: "INCOMPLETE",
  });
  assert.equal(results[1]!.ok, false);
  assert.match(results[1]!.ok ? "" : results[1]!.message, /duas unidades/u);

  const saved = await caller.assessments.byProgress({ progressId: fixture.progressId });
  assert.equal(saved.grades[0]!.score, 72.5);
  assert.deepEqual(saved.observations, [
    { phase: "BLOCK_ONE", competence: "ORAL", notes: "Boa fala" },
  ]);
  const untouched = await db.pedagogicalProgress.findUniqueOrThrow({
    where: { id: second },
    select: { assessmentId: true },
  });
  assert.equal(untouched.assessmentId, null);
});

void it("reports a stale version per student and keeps the rest of the class entry", async () => {
  const fixture = await assessmentFixture();
  const second = await classmate(fixture);
  const caller = assessmentCaller();
  await caller.assessments.save({ progressId: second, version: 0, grades: [oral(50)] });
  const results = await caller.assessments.saveBatch({
    entries: [
      { progressId: fixture.progressId, version: 0, grades: [oral(80)] },
      { progressId: second, version: 0, grades: [oral(65)] },
    ],
  });
  assert.equal(results[0]!.ok, true);
  assert.equal(results[1]!.ok, false);
  assert.match(results[1]!.ok ? "" : results[1]!.message, /alteradas por outra pessoa/u);
  const kept = await caller.assessments.byProgress({ progressId: second });
  assert.equal(kept.grades[0]!.score, 50);
});

void it("rejects a class entry that repeats a student", async () => {
  const fixture = await assessmentFixture();
  await assert.rejects(
    assessmentCaller().assessments.saveBatch({
      entries: [
        { progressId: fixture.progressId, version: 0, grades: [oral(80)] },
        { progressId: fixture.progressId, version: 0, grades: [oral(81)] },
      ],
    }),
    { code: "BAD_REQUEST" },
  );
});
