import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { TeacherRecord } from "../../src/features/teachers/record/format.js";
import {
  anyEvidence,
  matchingStudents,
  reasonsToLook,
  sortedStudents,
  type RecordStudent,
} from "../../src/features/teachers/record/student-model.js";
import { StudentNames } from "../../src/features/teachers/record/student-names.js";
import { StudentsLoading } from "../../src/features/teachers/record/students-loading.js";
import { StudentsTable } from "../../src/features/teachers/record/students-table.js";

const student = (name: string, fields: object = {}): RecordStudent =>
  ({
    id: name,
    name,
    score: null,
    level: "INSUFFICIENT_DATA",
    grades: null,
    attendance: { percent: null },
    pending: 0,
    ...fields,
  }) as never;
const classRow = (id: string, studentIds: string[]): TeacherRecord["classes"][number] =>
  ({
    id,
    name: `CODE-${id}`,
    scheduleType: "REGULAR",
    stages: [`Book ${id}`],
    schedule: [],
    studentCount: studentIds.length,
    studentIds,
    score: null,
    grades: null,
    attendance: { percent: null },
    presence: { average: null, students: [] },
    calls: { due: 0, confirmed: 0 },
  }) as never;

const ana = student("Ana", {
  score: 59,
  level: "PRIORITY",
  grades: 78,
  attendance: { percent: 50 },
});
const bia = student("Bia", { score: 90, level: "HEALTHY", grades: 91, attendance: { percent: 0 } });
const jose = student("José");
const first = { row: classRow("1", ["Ana", "Bia"]), students: [ana, bia] };
const second = { row: classRow("2", ["Ana", "José"]), students: [ana, jose] };
const data = {
  classes: [first.row, second.row],
  students: [ana, bia, jose],
  occurrences: [],
  attention: { calls: [], students: [], occurrenceIds: [], missingGrades: [] },
} as never;
const table = (single: boolean): string =>
  renderToStaticMarkup(
    <StudentsTable data={data} groups={[first, second]} single={single} back="/professores/1" />,
  );
const count = (html: string, name: string): number => html.split(`>${name}</a>`).length - 1;

void test("the reasons are in words, and the score speaks only when nothing else does", () => {
  assert.deepEqual(reasonsToLook(ana, 1), ["Faltas acima de 25%", "1 ocorrência sem intervenção"]);
  assert.deepEqual(reasonsToLook(student("Caio", { score: 75, level: "ATTENTION" }), 0), [
    "Score abaixo de 80",
  ]);
  assert.deepEqual(reasonsToLook(bia, 0), []);
});

const found = (search: string, followUp: boolean): string[] =>
  matchingStudents([ana, bia, jose], { search, followUp }).map(({ name }) => name);
void test("the search ignores accents and the filter keeps who needs follow-up", () => {
  assert.deepEqual(found(" jose", false), ["José"]);
  assert.deepEqual(found("", true), ["Ana"]);
});

const order = (descending: boolean): string[] =>
  sortedStudents([jose, bia, ana], { order: "score", descending }).map(({ name }) => name);
void test("who was never measured stays at the end in both directions", () => {
  assert.deepEqual(order(false), ["Ana", "Bia", "José"]);
  assert.deepEqual(order(true), ["Bia", "Ana", "José"]);
});

void test("a student of two classes is in both groups, and once in the single list", () => {
  assert.equal(count(table(false), "Ana"), 2);
  assert.equal(count(table(true), "Ana"), 1);
  assert.match(table(true), /Book 1, Book 2/u);
  assert.doesNotMatch(table(false) + table(true), /CODE-/u);
});

void test("before any record there are names only, without empty columns", () => {
  const names = { row: classRow("2", ["José"]), students: [jose] };
  const fresh = { classes: [names.row], students: [jose] } as never;
  assert.equal(anyEvidence(fresh), false);
  assert.equal(anyEvidence(data), true);
  const html = renderToStaticMarkup(<StudentNames data={fresh} groups={[names]} back="/p" />);
  assert.match(html, /href="\/alunos\/José\?secao=pedagogico"/u);
  assert.doesNotMatch(html, /sem dado|<table/u);
});

void test("the skeleton already carries the final headings", () => {
  assert.match(renderToStaticMarkup(<StudentsLoading />), /O que olhar.*Ocorrências abertas/u);
});
