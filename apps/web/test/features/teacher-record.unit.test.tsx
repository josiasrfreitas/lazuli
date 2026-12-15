import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { attentionItems } from "../../src/features/teachers/record/attention.js";
import { AttentionList } from "../../src/features/teachers/record/attention-list.js";
import {
  lessonMoment,
  scheduleText,
  type NextLesson,
  type TeacherRecord,
} from "../../src/features/teachers/record/format.js";
import { NextLessons } from "../../src/features/teachers/record/next-lessons.js";

const time = (clock: string): Date => new Date(`1970-01-01T${clock}:00Z`);
const schedule = (["THURSDAY", "TUESDAY"] as const).map((weekday) => ({
  weekday,
  startTime: time("19:00"),
  endTime: time("20:30"),
}));
const classRow = (id: string): TeacherRecord["classes"][number] =>
  ({ id, name: `CODE-${id}`, scheduleType: "REGULAR", stages: [`Book ${id}`], schedule }) as never;
const record = (attention: Partial<TeacherRecord["attention"]>): TeacherRecord =>
  ({
    classes: ["1", "2", "3"].map((id) => classRow(id)),
    students: ["Ana Lima", "Bia Souza", "Caio Reis", "Davi Luz"].map((name, index) => ({
      id: `s${index}`,
      name,
    })),
    occurrences: [{ id: "o1", title: "Sem material", date: "2026-12-10" }],
    attention: { calls: [], students: [], occurrenceIds: [], missingGrades: [], ...attention },
  }) as never;
const call = (classId: string): TeacherRecord["attention"]["calls"][number] => ({
  classId,
  lessons: [{ sessionId: `l${classId}`, date: "2026-12-08" }],
});
const refetch = (): void => {};
const ready = <Data,>(data: Data): { data: Data; isError: boolean; refetch: () => void } => ({
  data,
  isError: false,
  refetch,
});
const list = (read: Parameters<typeof AttentionList>[0]["read"]): string =>
  renderToStaticMarkup(<AttentionList read={read} back="/docentes/1" onGo={refetch} />);

void test("a class is said by stage, days and time, never by its code", () => {
  assert.equal(scheduleText(schedule), "Terça e quinta, 19:00 às 20:30");
  const html = list(ready(record({ calls: [call("1")] })));
  assert.match(html, /1 chamada sem confirmar em Book 1/u);
  assert.match(html, /secao=aulas&amp;aula=l1&amp;voltar=%2Fdocentes%2F1/u);
  assert.doesNotMatch(html, /CODE-/u);
});

void test("three classes waiting become one line", () => {
  const [only, ...rest] = attentionItems(
    record({ calls: ["1", "2", "3"].map((id) => call(id)) }),
    "/",
  );
  assert.equal(only?.title, "3 chamadas sem confirmar em 3 turmas");
  assert.equal(rest.length, 0);
});

void test("a grade the classmates have is information and names at most three students", () => {
  const [item] = attentionItems(
    record({
      missingGrades: [
        {
          classId: "1",
          stageId: "b",
          stageName: "Book 1",
          phase: "BLOCK_ONE",
          studentIds: ["s0", "s1", "s2", "s3"],
        },
      ],
    }),
    "/",
  );
  assert.equal(item?.tone, "info");
  assert.match(item?.detail ?? "", /Ana Lima, Bia Souza, Caio Reis e mais 1$/u);
});

void test("the list has its own quiet, loading and failed states", () => {
  assert.match(list(ready(record({}))), /Chamadas em dia/u);
  const loading = list({ data: undefined, isError: false, refetch });
  assert.match(loading, /aria-busy="true"/u);
  assert.equal(loading.match(/<li/gu)?.length, 3);
  assert.match(list({ data: undefined, isError: true, refetch }), /role="alert".*Tentar/u);
});

const lesson = {
  classId: "c1",
  className: "CODE-1",
  stageName: null,
  scheduleType: "PERSONALIZED",
  date: "2026-12-19",
  startTime: "10:00",
  endTime: "11:00",
  substituting: true,
} satisfies NextLesson;

void test("next lessons say when in words, the class without its code, and a substitution", () => {
  assert.equal(lessonMoment(lesson, "2026-12-19"), "Hoje, 10:00");
  assert.equal(lessonMoment(lesson, "2026-12-18"), "Amanhã, 10:00");
  const html = renderToStaticMarkup(
    <NextLessons
      read={ready({ today: "2026-12-15", upcoming: [lesson], byClass: [] })}
      record={undefined}
      back="/docentes/1"
      onWeek={refetch}
    />,
  );
  assert.match(html, /Sáb 19\/12, 10:00/u);
  assert.match(html, />PPT</u);
  assert.match(html, /Substituição/u);
  assert.doesNotMatch(html, /CODE-/u);
});
