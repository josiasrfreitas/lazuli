import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import {
  createConversation,
  openConversation,
  SourceError,
  type Conversation,
} from "../../src/assistant/index.js";
import { listClassRoster } from "../../src/classes/read.js";
import {
  ADMIN,
  CLASS_A_CODE,
  caller,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
  TEACHER_A_NAME,
} from "../support/students-list-test-support.js";

before(async () => {
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
});
after(cleanStudentsListFixture);

async function schoolChat(nome: string, operations: boolean): Promise<Conversation> {
  const options = { signal: new AbortController().signal };
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  await assert.rejects(createConversation({ db, staffUser: teacher, now: NOW }), SourceError);
  const where = { id: ADMIN.id };
  try {
    await db.user.update({ where, data: { role: "SECRETARY" } });
    const limited = { db, staffUser: { ...ADMIN, role: "SECRETARY" as const }, now: NOW };
    const restricted = await openConversation(limited, await createConversation(limited), options);
    const source = (await restricted.catalog()).find((item) => item.key === nome);
    assert.equal(Boolean(source), operations);
    if (source) {
      assert.ok(source.columns.every((column) => column.name !== "professor"));
      await assert.rejects(
        restricted.read({ nome, filtros: { professor: "PROFESSOR_001" } }),
        SourceError,
      );
    } else await assert.rejects(restricted.read({ nome }), SourceError);
  } finally {
    await db.user.update({ where, data: { role: "ADMIN" } });
  }
  const session = { db, staffUser: ADMIN, now: NOW };
  return openConversation(session, await createConversation(session), options);
}

void it("matches the roster for the entry period and limits access to structured fields", async () => {
  const nome = "lista_matriculas";
  const chat = await schoolChat(nome, true);
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
  const input = { database: db, id: group.id, now: NOW, search: "", page: 1, pageSize: 10 };
  const roster = await listClassRoster({ ...input, situations: [] });
  const current = await listClassRoster({ ...input, situations: ["CURRENT"] });
  const student = roster.rows[0]?.student;
  assert.ok(student);
  const aluno = await chat.mask(student.fullName);
  assert.match(aluno, /^ALUNO_\d+$/u);
  const period = { de: "2044-02-01", ate: "2044-02-01" };
  const one = await chat.read({ nome, filtros: { ...period, aluno } });
  assert.equal(one.result.total, 1);
  const turma = one.result.rows[0]?.turma;
  assert.ok(typeof turma === "string");
  const { result } = await chat.read({ nome, filtros: { ...period, turma } });
  assert.equal(result.total, roster.total);
  assert.equal(result.rows.filter((row) => row.ocupa_vaga).length, current.total);
  assert.ok(result.rows.every((row) => !Object.hasOwn(row, "observacoes")));
  await assert.rejects(chat.read({ nome, filtros: { observacoes: "x" } }), SourceError);
  await assert.rejects(chat.read({ nome, filtros: { ocupa_vaga: "sim" } }), SourceError);
  const empty = await chat.read({ nome, filtros: { ate: "2044-01-31", aluno } });
  assert.equal(empty.result.total, 0);
});

void it("matches confirmed marks on the weekly dashboard through today", async () => {
  const nome = "lista_presencas";
  const chat = await schoolChat(nome, true);
  const weeks = await caller().dashboard.weeklyAttendance({ year: 2044 });
  const period = { de: "2044-01-01", ate: "2044-12-31" };
  const { result } = await chat.read({ nome, filtros: period });
  assert.equal(
    result.total,
    weeks.reduce((total, week) => total + week.marked, 0),
  );
  assert.equal(
    result.rows.filter((row) => row.presente).length,
    weeks.reduce((total, week) => total + week.present, 0),
  );
  const aluno = result.rows[0]?.aluno;
  assert.ok(typeof aluno === "string");
  const filtered = await chat.read({ nome, filtros: { ...period, aluno } });
  assert.deepEqual(
    filtered.result.rows,
    result.rows.filter((row) => row.aluno === aluno),
  );
  await assert.rejects(chat.read({ nome, filtros: { presente: "sim" } }), SourceError);
  const empty = await chat.read({ nome, filtros: { de: "2044-04-16" } });
  assert.equal(empty.result.total, 0);
});

void it("matches non-cancelled sessions and distinguishes a confirmed roll from a lesson record", async () => {
  const nome = "lista_aulas";
  const chat = await schoolChat(nome, true);
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
  const page = await caller().classes.sessions({ id: group.id });
  const period = { de: "2044-03-01", ate: "2044-03-31" };
  const professor = await chat.mask(TEACHER_A_NAME);
  const { result } = await chat.read({ nome, filtros: { ...period, professor } });
  assert.equal(result.total, page.rows.filter((row) => row.status === "SCHEDULED").length);
  assert.ok(result.total > 0);
  assert.ok(
    result.rows.every(
      (row) =>
        row.professor === professor &&
        row.titular === professor &&
        row.chamada_confirmada &&
        !row.registro_com_chamada,
    ),
  );
  await assert.rejects(chat.read({ nome, filtros: { situacao_chamada: "inválida" } }), SourceError);
  assert.equal(
    (await chat.read({ nome, filtros: { ...period, professor, registro_com_chamada: true } }))
      .result.total,
    0,
  );
});

void it("matches the weekly slots in the class list for a teacher", async () => {
  const nome = "lista_horarios";
  const chat = await schoolChat(nome, true);
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  const page = await caller().classes.list({ teacherIds: [teacher.id] });
  const professor = await chat.mask(teacher.name);
  const { result } = await chat.read({ nome, filtros: { professor } });
  assert.equal(
    result.total,
    page.rows.reduce((total, row) => total + row.scheduleSlots.length, 0),
  );
  assert.ok(result.total > 0);
  assert.ok(result.rows.every((row) => row.professor === professor && row.dia === row.dia_semana));
  await assert.rejects(chat.read({ nome, filtros: { dia: "inválido" } }), SourceError);
  assert.equal((await chat.read({ nome, filtros: { professor, dia: "domingo" } })).result.total, 0);
});

void it("matches the teacher directory and sums regular weekly slots", async () => {
  const nome = "lista_professores";
  const chat = await schoolChat(nome, false);
  const page = await caller().teachers.directory({});
  assert.equal((await chat.read({ nome })).result.total, page.total);
  const professor = await chat.mask(TEACHER_A_NAME);
  const { result } = await chat.read({ nome, filtros: { professor } });
  assert.equal(result.total, 1);
  assert.equal(result.rows[0]?.turmas, 1);
  assert.equal(result.rows[0]?.horas_semanais, 3);
  await assert.rejects(chat.read({ nome, filtros: { turmas: "uma" } }), SourceError);
  assert.equal(
    (await chat.read({ nome, filtros: { professor, ate: "1900-01-01" } })).result.total,
    0,
  );
});
