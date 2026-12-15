import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { TeacherRecord } from "../../src/features/teachers/record/format.js";
import {
  indicatorsOf,
  mostAbsent,
  rankedClasses,
  unitAverage,
} from "../../src/features/teachers/record/indicators.js";
import { IndicatorsLoading } from "../../src/features/teachers/record/indicators-loading.js";
import { HealthBody } from "../../src/features/teachers/record/student-indicators.js";
import { RecordsBody } from "../../src/features/teachers/record/work-indicators.js";

type Row = TeacherRecord["classes"][number];
const classRow = (id: string, fields: object = {}): Row =>
  ({
    id,
    name: `CODE-${id}`,
    scheduleType: "REGULAR",
    stages: [`Book ${id}`],
    schedule: [],
    studentIds: [],
    score: null,
    grades: null,
    attendance: { percent: null },
    presence: { average: null, students: [] },
    calls: { due: 0, confirmed: 0 },
    lessons: [],
    phases: [],
    ...fields,
  }) as never;
const record = (fields: object): TeacherRecord =>
  ({
    coveredStudents: 0,
    studentCount: 0,
    grades: null,
    attendance: { percent: null },
    calls: { due: 0, confirmed: 0 },
    classes: [],
    students: [],
    occurrences: [],
    attention: { calls: [], students: [], occurrenceIds: [], missingGrades: [] },
    ...fields,
  }) as never;

void test("a question without an answer waits in words, and the missing calls stay out of it", () => {
  assert.deepEqual(
    indicatorsOf(record({ classes: [classRow("1")], calls: { due: 4, confirmed: 0 } })),
    { ready: ["load"], waiting: ["health", "absence", "grades"] },
  );
  assert.deepEqual(
    indicatorsOf(
      record({
        classes: [classRow("1")],
        coveredStudents: 1,
        grades: 70,
        attendance: { percent: 0 },
        calls: { due: 1, confirmed: 1 },
        occurrences: [{ id: "o" }],
      }),
    ),
    { ready: ["health", "absence", "grades", "records", "load", "occurrences"], waiting: [] },
  );
});

void test("a class without the number comes last in either direction", () => {
  const rows = [classRow("none"), classRow("low", { score: 50 }), classRow("high", { score: 90 })];
  const order = (first: "lowest" | "highest"): string[] =>
    rankedClasses(rows, { by: (row) => row.score, first }).map(({ id }) => id);
  assert.deepEqual(order("lowest"), ["low", "high", "none"]);
  assert.deepEqual(order("highest"), ["high", "low", "none"]);
});

void test("the unit average weighs each class by its graded students", () => {
  const data = record({
    classes: [
      classRow("1", { phases: [{ phase: "BLOCK_ONE", average: 60, assessed: 3 }] }),
      classRow("2", { phases: [{ phase: "BLOCK_ONE", average: 80, assessed: 1 }] }),
    ],
  });
  assert.equal(unitAverage(data, "BLOCK_ONE"), 65);
  assert.equal(unitAverage(data, "BLOCK_TWO"), null);
});

const absent = (name: string, percent: number | null): object => ({
  id: name,
  name,
  attendance: { percent },
});
void test("who never missed a lesson is not named among the most absent", () => {
  const data = record({ students: [absent("Ana", 0), absent("Bia", 12), absent("Caio", null)] });
  assert.deepEqual(
    mostAbsent(data, 3).map(({ name }) => name),
    ["Bia"],
  );
});

void test("levels and lessons are said in words, and a class never by its code", () => {
  const data = record({
    coveredStudents: 1,
    studentCount: 2,
    calls: { due: 2, confirmed: 1 },
    attention: { calls: [], students: [{ id: "a" }], occurrenceIds: [], missingGrades: [] },
    students: [
      { id: "a", name: "Ana", level: "PRIORITY" },
      { id: "b", name: "Bia", level: "INSUFFICIENT_DATA" },
    ],
    classes: [
      classRow("1", {
        studentIds: ["a", "b"],
        score: 41,
        calls: { due: 2, confirmed: 1 },
        lessons: [
          { sessionId: "s1", date: "2026-12-01", confirmed: true },
          { sessionId: "s2", date: "2026-12-03", confirmed: false },
        ],
      }),
    ],
  });
  const body = { data, id: "t", back: "/professores/t" };
  const health = renderToStaticMarkup(<HealthBody {...body} />);
  assert.match(health, /Book 1: 1 prioritário e 1 sem dado/u);
  assert.match(health, /de 1 aluno com score para acompanhar/u);
  const records = renderToStaticMarkup(<RecordsBody {...body} />);
  assert.match(records, /1 pendente/u);
  assert.equal(records.match(/<li data-missing/gu)?.length, 1);
  assert.doesNotMatch(health + records, /CODE-/u);
});

void test("the loading board names the cards it is about to fill", () => {
  const html = renderToStaticMarkup(<IndicatorsLoading />);
  assert.match(html, /role="status" aria-label="Carregando indicadores"/u);
  assert.match(html, /Quais turmas precisam de apoio\?/u);
});
