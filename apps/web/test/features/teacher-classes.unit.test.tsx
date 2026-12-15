import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { ClassHistory } from "../../src/features/teachers/record/class-history.js";
import { ClassesLoading } from "../../src/features/teachers/record/classes-loading.js";
import { classViews, type ClassView } from "../../src/features/teachers/record/class-model.js";
import { ClassRoom } from "../../src/features/teachers/record/class-room.js";
import { ClassSelector } from "../../src/features/teachers/record/class-selector.js";
import type { TeacherRecord } from "../../src/features/teachers/record/format.js";

type Row = TeacherRecord["classes"][number];
type Student = TeacherRecord["students"][number];
const time = (clock: string): Date => new Date(`1970-01-01T${clock}:00Z`);
const classRow = (id: string, fields: Partial<Row> = {}): Row =>
  ({
    id,
    name: `CODE-${id}`,
    scheduleType: "REGULAR",
    stages: [`Book ${id}`],
    schedule: [{ weekday: "TUESDAY", startTime: time("19:00"), endTime: time("20:30") }],
    studentCount: 0,
    studentIds: [],
    score: null,
    grades: null,
    attendance: { percent: null },
    calls: { due: 0, confirmed: 0 },
    lessons: [],
    presence: { average: null, students: [] },
    calendar: { elapsed: 0, total: 0, endsOn: null },
    phases: [],
    ...fields,
  }) as never;
const student = (id: string, fields: Partial<Student>): Student =>
  ({ id, name: id, score: null, level: "INSUFFICIENT_DATA", grades: null, ...fields }) as never;
const record = (fields: Partial<TeacherRecord>): TeacherRecord =>
  ({
    classes: [],
    students: [],
    attention: { calls: [], students: [], occurrenceIds: [], missingGrades: [] },
    ...fields,
  }) as never;
const nothing = (): void => {};
const room = (view: ClassView | undefined): string =>
  view
    ? renderToStaticMarkup(<ClassRoom view={view} back="/docentes/1" alone onWeek={nothing} />)
    : "";

void test("the class that asks for the most comes first, the calm ones by their next lesson", () => {
  const views = classViews(
    record({
      classes: [
        classRow("later"),
        classRow("sooner"),
        classRow("people", { studentIds: ["bia"] }),
        classRow("calls", { calls: { due: 3, confirmed: 2 } }),
      ],
      students: [student("bia", { score: 41, level: "PRIORITY" })],
    }),
    {
      today: "2026-12-15",
      byClass: [
        { classId: "later", date: "2026-12-18", startTime: "10:00" },
        { classId: "sooner", date: "2026-12-16", startTime: "10:00" },
      ] as never,
    },
  );
  assert.deepEqual(
    views.map(({ row }) => row.id),
    ["calls", "people", "sooner", "later"],
  );
});

void test("every student is listed, lowest score first, and only who needs it carries a reason", () => {
  const [view] = classViews(
    record({
      classes: [
        classRow("1", {
          studentIds: ["Ana", "Bia", "Caio", "Davi"],
          studentCount: 4,
          presence: {
            average: 80,
            students: [
              { studentId: "Bia", percent: 60 },
              { studentId: "Davi", percent: 50 },
            ],
          },
        }),
      ],
      students: [
        student("Ana", {}),
        student("Davi", { score: 92, level: "HEALTHY" }),
        student("Caio", { score: 75, level: "ATTENTION" }),
        student("Bia", { score: 41, level: "PRIORITY", grades: 52 }),
        student("Outra turma", { score: 10, level: "PRIORITY" }),
      ],
    }),
  );
  assert.deepEqual(
    view?.students.map(({ id, reason }) => [id, reason]),
    [
      ["Bia", "40% de faltas · Média 52, corte 60"],
      ["Caio", "Score abaixo de 80"],
      ["Davi", ""],
      ["Ana", ""],
    ],
  );
  assert.equal(view?.toFollowUp, 2);
  assert.match(room(view), /href="\/alunos\/Bia\?secao=pedagogico"/u);
});

void test("the selector says what it has no number for, and never the class code", () => {
  const views = classViews(
    record({
      classes: [
        classRow("1", { calls: { due: 2, confirmed: 0 } }),
        classRow("2", { score: 84, presence: { average: 83.4, students: [] } }),
      ],
    }),
  );
  const [first] = views;
  const html = first
    ? renderToStaticMarkup(<ClassSelector views={views} chosen={first} onChoose={nothing} />)
    : "";
  assert.equal(html.match(/sem dado/gu)?.length, 2);
  assert.match(html, /2 chamadas sem confirmar/u);
  assert.match(html, /83%/u);
  assert.match(html, /Terça, 19:00 às 20:30/u);
  assert.doesNotMatch(html, /CODE-/u);
});

void test("the room tells a missing call from the absences, and presence from the semester", () => {
  const lesson = { startTime: "19:00", endTime: "20:30" };
  const [view] = classViews(
    record({
      classes: [
        classRow("1", {
          calls: { due: 3, confirmed: 2 },
          lessons: [
            {
              ...lesson,
              sessionId: "a",
              date: "2026-12-01",
              confirmed: true,
              marked: 6,
              absent: 0,
            },
            {
              ...lesson,
              sessionId: "b",
              date: "2026-12-08",
              confirmed: true,
              marked: 6,
              absent: 2,
            },
            {
              ...lesson,
              sessionId: "c",
              date: "2026-12-14",
              confirmed: false,
              marked: 0,
              absent: 0,
            },
          ],
          presence: { average: 83, students: [] },
          calendar: { elapsed: 30, total: 40, endsOn: "2027-01-28" },
        }),
      ],
    }),
  );
  const html = room(view);
  assert.match(html, /Seg 14\/12.*Ver aula.*Ter 08\/12.*2 faltas.*Ter 01\/12.*Todos presentes/u);
  assert.match(html, /secao=aulas&amp;aula=c&amp;voltar=%2Fdocentes%2F1/u);
  assert.match(html, /Aula 30 de 40.*Termina em 28\/01.*Faltam 10 aulas/u);
  assert.match(html, /Presença.*83%/u);
  assert.match(html, /Nenhum aluno nesta turma/u);
});

void test("loading keeps the shape of the selector and of the four panels", () => {
  const html = renderToStaticMarkup(<ClassesLoading />);
  assert.match(html, /role="status"/u);
  assert.match(html, /Aulas recentes.*Alunos.*Notas por unidade.*Andamento/u);
});

void test("without the indicators, every class still opens from the history", () => {
  const cache = new QueryClient();
  const input = { id: "t", page: 1, pageSize: 25 };
  cache.setQueryData(getQueryKey(trpc.teachers.classes, input, "query"), {
    page: 1,
    pageCount: 1,
    rows: [
      {
        id: "ppt",
        scheduleType: "PERSONALIZED",
        format: "IN_PERSON",
        sharedStage: null,
        scheduleSlots: [],
        studentCount: 1,
        semester: { name: "2026.2" },
        status: "ACTIVE",
      },
    ],
  });
  try {
    const html = renderToStaticMarkup(
      <trpc.Provider queryClient={cache} client={createTRPCClient()}>
        <QueryClientProvider client={cache}>
          <ClassHistory id="t" back="/professores/t" startOpen />
        </QueryClientProvider>
      </trpc.Provider>,
    );
    assert.match(html, /href="\/turmas\/ppt\?voltar=%2Fprofessores%2Ft">PPT/u);
  } finally {
    cache.clear();
  }
});
