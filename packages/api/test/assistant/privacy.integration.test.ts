import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { readSource, sources } from "../../src/assistant/sources/index.js";
import { catalogLabels, semesterLabel } from "../../src/assistant/sources/labels.js";
import { limit } from "../../src/assistant/sources/contract.js";
import {
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
  PREFIX,
  TEACHER_A_NAME,
  TEACHER_B_NAME,
} from "../support/students-list-test-support.js";

const paths = new Set(sources.flatMap((source) => source.paths));
const names = new Map<string, string>();
const teachers = new Set<string>();
const tokens = new Map<string, string>();
const privateTerm = "Synthetic Example";
before(async () => {
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
  await db.stage.updateMany({ where: { name: PREFIX + "Stage" }, data: { internalCode: "E1" } });
  const people = await db.user.findMany({
    where: { name: { in: [TEACHER_A_NAME, TEACHER_B_NAME] } },
    select: { id: true },
  });
  for (const row of people) teachers.add(row.id);
  const student = await db.student.findFirstOrThrow({
    where: { fullName: { startsWith: PREFIX }, enrollments: { some: {} } },
    select: { id: true },
  });
  tokens.set(student.id, "ALUNO_001");
  names.set("ALUNO_001", privateTerm);
});
after(cleanStudentsListFixture);

function session(role: "SECRETARY" | "TEACHER" | "ADMIN"): Parameters<typeof readSource>[0] {
  return {
    db,
    requestId: "test",
    now: NOW,
    references: {
      stages: new Map<string, string>(),
      personRef: (value: string) => (names.has(value) ? value : null),
      token: (id: string) => {
        if (role !== "ADMIN" && teachers.has(id)) throw new Error("Denied field touched");
        const value = tokens.get(id) ?? "REF_" + String(tokens.size + 1);
        tokens.set(id, value);
        return value;
      },
      matchesName: (value: string | number | boolean | null, term: string) =>
        names.get(String(value)) === term,
    },
    authorize: () =>
      Promise.resolve({ actor: { id: "fixture", role, client: "chat" as const }, paths }),
  };
}

for (const nome of ["lista_turmas", "lista_alunos"]) {
  void it("does not tokenize restricted teachers in " + nome, async () => {
    const reply = await readSource(session("SECRETARY"), { nome });
    assert.equal(reply.status, "ok");
    assert.ok(reply.result.total > 0);
    assert.equal(
      reply.result.rows.some((row) => Object.hasOwn(row, "professor")),
      false,
    );
  });
}
for (const { key: nome } of sources) {
  void it("denies the teacher profile for " + nome, async () => {
    const reply = await readSource(session("TEACHER"), { nome });
    assert.deepEqual(reply, { status: "feedback", message: "Sem acesso." });
  });
}
void it("uses the stage code even with an empty name directory", async () => {
  const reply = await readSource(session("ADMIN"), {
    nome: "lista_alunos",
    filtros: { aluno: "ALUNO_001" },
  });
  assert.equal(reply.status, "ok");
  assert.equal(reply.result.rows[0]?.estagio, "E1");
  const miss = await readSource(session("ADMIN"), {
    nome: "lista_alunos",
    filtros: { estagio: "missing" },
  });
  assert.equal(miss.status, "feedback");
  assert.equal(miss.message.includes(PREFIX + "Stage"), false);
});
for (const filtros of [{ aluno: privateTerm }, { campoNome: "aluno", nomeContem: privateTerm }]) {
  void it(
    "returns only permitted references for " + Object.keys(filtros).join(" and "),
    async () => {
      const reply = await readSource(session("SECRETARY"), { nome: "lista_alunos", filtros });
      assert.equal(reply.status, "ok");
      assert.deepEqual(reply.result.filters, { aluno: ["ALUNO_001"] });
      assert.equal(reply.result.total, 1);
      assert.equal(JSON.stringify(reply).includes(privateTerm), false);
    },
  );
}
void it("does not echo unmatched names", async () => {
  const reply = await readSource(session("SECRETARY"), {
    nome: "lista_alunos",
    filtros: { campoNome: "aluno", nomeContem: "missing" },
  });
  assert.deepEqual(reply, {
    status: "feedback",
    message: "Nenhuma pessoa encontrada para esse termo.",
  });
});
void it("refuses oversized student results before tokenizing a single row", async (context) => {
  const prefix = "Assistant size fixture ";
  context.after(async () => {
    await db.student.deleteMany({ where: { fullName: { startsWith: prefix } } });
  });
  await db.student.createMany({
    data: Array.from({ length: limit + 1 }, (_value, index) => ({
      fullName: prefix + String(index),
      status: "ACTIVE" as const,
    })),
  });
  const reply = await readSource(session("SECRETARY"), { nome: "lista_alunos" });
  assert.deepEqual(reply, {
    status: "feedback",
    message: "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
  });
});

void it("orders students by registration timestamp then id across repeated reads", async (context) => {
  const date = "2043-11-03";
  const early = new Date(date + "T10:00:00Z");
  const late = new Date(date + "T11:00:00Z");
  const prefix = PREFIX + "Order ";
  const fixtures = [
    { id: "00000000-0000-4000-8000-000000000001", createdAt: late, fullName: prefix + "A" },
    { id: "00000000-0000-4000-8000-000000000003", createdAt: early, fullName: prefix + "B" },
    { id: "00000000-0000-4000-8000-000000000002", createdAt: early, fullName: prefix + "C" },
  ];
  context.after(async () => {
    await db.student.deleteMany({ where: { fullName: { startsWith: prefix } } });
  });
  for (const row of fixtures) {
    await db.student.create({ data: { ...row, status: "ACTIVE" } });
    tokens.set(row.id, "ALUNO_10" + row.id.slice(-1));
  }
  const request = { nome: "lista_alunos", filtros: { de: date, ate: date } };
  const first = await readSource(session("SECRETARY"), request);
  assert.equal(first.status, "ok");
  assert.deepEqual(
    first.result.rows.map((row) => row.aluno),
    ["ALUNO_102", "ALUNO_103", "ALUNO_101"],
  );
  assert.deepEqual(await readSource(session("SECRETARY"), request), first);
});

void it("keeps editable semester and track labels out of rows and suggestions", async () => {
  const reply = await readSource(session("ADMIN"), { nome: "lista_turmas" });
  assert.equal(reply.status, "ok");
  const fixture = reply.result.rows.find((row) => row.estagio === "E1");
  assert.equal(fixture?.semestre, "2044-02-01 a 2044-06-30");
  assert.equal(fixture?.trilha, null);
  for (const field of ["semestre", "trilha"]) {
    const miss = await readSource(session("ADMIN"), {
      nome: "lista_turmas",
      filtros: { [field]: "missing" },
    });
    assert.equal(JSON.stringify(miss).includes(PREFIX), false);
  }
});

void it("allows only catalog labels, even when the stage code itself contains free text", async () => {
  const labels = await catalogLabels();
  assert.equal(labels.stage(privateTerm), null);
  assert.equal(labels.stage("E1"), "E1");
  const productLine = { key: "adult" };
  assert.equal(labels.track({ productLine, name: privateTerm }), null);
  const name = "Adultos / English Main";
  assert.equal(labels.track({ productLine, name }), name);
  assert.equal(labels.track({ productLine: { key: "unknown" }, name }), null);
  assert.equal(semesterLabel({ name: "2044.1", startDate: NOW, endDate: NOW }), "2044.1");
});
