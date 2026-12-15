import assert from "node:assert/strict";
import { it } from "node:test";
import { compareWithClass, type AcademicGrade } from "@lazuli/domain";

const oral = (blockOne: number | null, blockTwo: number | null = null): AcademicGrade[] => [
  ...(blockOne === null
    ? []
    : [{ competence: "ORAL" as const, phase: "BLOCK_ONE" as const, score: blockOne }]),
  ...(blockTwo === null
    ? []
    : [{ competence: "ORAL" as const, phase: "BLOCK_TWO" as const, score: blockTwo }]),
];
const oralOf = (
  result: ReturnType<typeof compareWithClass>,
): (typeof result)["competences"][number] =>
  result.competences.find((row) => row.competence === "ORAL")!;

void it("compares with the class only from four graded classmates on", () => {
  const own = oral(60, 80);
  const three = [oral(50, 50), oral(60, 60), oral(70, 70)];
  const hidden = compareWithClass(own, three);
  assert.equal(oralOf(hidden).value, 70);
  assert.equal(oralOf(hidden).classAverage, null);
  assert.equal(hidden.average, 70);
  assert.equal(hidden.classAverage, null);

  const shown = compareWithClass(own, [...three, oral(100, 100)]);
  // (70 + 50 + 60 + 70 + 100) / 5
  assert.equal(oralOf(shown).classAverage, 70);
  assert.equal(shown.classAverage, 70);
});

void it("measures the class over the blocks the student already has", () => {
  const complete = [oral(40, 100), oral(50, 100), oral(60, 100), oral(70, 100)];
  const result = compareWithClass(oral(80), complete);
  assert.equal(oralOf(result).value, 80);
  // Block two is ignored: (80 + 40 + 50 + 60 + 70) / 5
  assert.equal(oralOf(result).classAverage, 60);

  // Classmates still in block one do not count against a student who finished both.
  const partial = compareWithClass(oral(80, 80), [...complete.slice(0, 3), oral(70)]);
  assert.equal(oralOf(partial).classAverage, null);
});

void it("uses the recovery once both blocks are graded, for the student and the class", () => {
  const recovered = [
    ...oral(40, 40),
    { competence: "ORAL" as const, phase: "RECOVERY" as const, score: 90 },
  ];
  const result = compareWithClass(recovered, [recovered, oral(70, 70), oral(70, 70), oral(80, 80)]);
  assert.equal(oralOf(result).value, 90);
  // (90 + 90 + 70 + 70 + 80) / 5
  assert.equal(oralOf(result).classAverage, 80);
});

void it("hides the overall class average when one graded competence has no comparison", () => {
  const written = { competence: "WRITTEN" as const, phase: "BLOCK_ONE" as const, score: 100 };
  const result = compareWithClass([...oral(60), written], [oral(60), oral(60), oral(60), oral(60)]);
  assert.equal(result.average, 80);
  assert.equal(oralOf(result).classAverage, 60);
  assert.equal(result.classAverage, null);
});

void it("has no average before the first grade", () => {
  const result = compareWithClass([], [oral(60), oral(60), oral(60), oral(60)]);
  assert.equal(result.average, null);
  assert.equal(result.classAverage, null);
  assert.equal(oralOf(result).value, null);
});
