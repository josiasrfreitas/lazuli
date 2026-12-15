import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { renderToStaticMarkup } from "react-dom/server";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { ClassesSection } from "../../src/features/teachers/record/classes-section.js";
import { HeaderFacts } from "../../src/features/teachers/record/header-facts.js";
import { TeacherOverview } from "../../src/features/teachers/record/overview.js";
import { StudentsSection } from "../../src/features/teachers/record/students-section.js";

const id = "t";
const none = { percent: null };
const earlierClass = {
  id: "1",
  name: "TC1",
  scheduleType: "REGULAR",
  stages: ["Book 1"],
  schedule: [],
  studentCount: 1,
  studentIds: ["a"],
  score: null,
  grades: null,
  attendance: none,
  calls: { due: 2, confirmed: 0 },
};
/** What the API answered before the record page: no `attention`, no facts by class. */
const earlier = {
  through: "2026-12-15",
  semesters: ["2026.2"],
  score: null,
  coveredStudents: 0,
  studentCount: 1,
  assessedStudents: 0,
  grades: null,
  attendance: none,
  calls: { due: 2, confirmed: 0 },
  students: [
    {
      id: "a",
      name: "Ana",
      score: null,
      level: "INSUFFICIENT_DATA",
      grades: null,
      attendance: none,
      pending: 0,
    },
  ],
  books: [],
  classes: [earlierClass],
  occurrences: [],
};
const attention = { calls: [], students: [], occurrenceIds: [], missingGrades: [] };
const current = {
  ...earlier,
  attention,
  classes: [
    {
      ...earlierClass,
      lessons: [],
      presence: { average: null, students: [] },
      calendar: { elapsed: 0, total: 0, endsOn: null },
      phases: [],
    },
  ],
};

function page(section: ReactElement, metrics: object): string {
  const cache = new QueryClient();
  cache.setQueryData(getQueryKey(trpc.teachers.metrics, { id }, "query"), metrics);
  cache.setQueryData(getQueryKey(trpc.teachers.agenda, { id }, "query"), { rows: [], minutes: 0 });
  cache.setQueryData(getQueryKey(trpc.teachers.nextLessons, { id }, "query"), {
    today: "2026-12-15",
    upcoming: [],
    byClass: [],
    rows: [],
  });
  try {
    return renderToStaticMarkup(
      <NuqsTestingAdapter>
        <trpc.Provider queryClient={cache} client={createTRPCClient()}>
          <QueryClientProvider client={cache}>{section}</QueryClientProvider>
        </trpc.Provider>
      </NuqsTestingAdapter>,
    );
  } finally {
    cache.clear();
  }
}
const overview = <TeacherOverview id={id} back="/p" onGo={() => {}} />;
const classes = <ClassesSection id={id} back="/p" />;
const students = <StudentsSection id={id} back="/p" />;

void test("an answer of the earlier API is an unavailable reading, never a quiet one", () => {
  const html = page(overview, earlier);
  assert.match(html, /Não foi possível carregar as pendências do docente/u);
  assert.match(html, /Não foi possível carregar os indicadores/u);
  assert.equal(html.match(/Tentar novamente/gu)?.length, 2);
  assert.doesNotMatch(html, /Chamadas em dia|Em dia|sem dado/u);
  for (const section of [classes, students])
    assert.match(page(section, earlier), /role="alert".*Tentar novamente/u);
  assert.equal(page(<HeaderFacts id={id} />, earlier), "");
});

void test("one class without the new facts is enough to refuse the answer", () => {
  assert.match(page(classes, { ...earlier, attention }), /role="alert".*Tentar novamente/u);
});

void test("the current answer is read as it came", () => {
  for (const section of [overview, classes, students])
    assert.doesNotMatch(page(section, current), /role="alert"/u);
  assert.match(page(overview, current), /Como é a semana de trabalho/u);
  assert.match(page(<HeaderFacts id={id} />, current), /1 turma · 1 aluno/u);
});
