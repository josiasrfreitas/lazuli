import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedStudent,
} from "../support/dashboard-test-support.js";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { view } from "../../src/assistant/prompt.js";
import { page } from "../../src/assistant/window.js";
import type { Result } from "../../src/assistant/result.js";
import { subject } from "./subject.js";

void it("matches the dashboard cohort including eligible students without a proposal", async (test) => {
  await ensureDashboardUsers();
  const ids = await seedDashboardCatalog();
  const classId = await seedClass({ ...ids, teacherId: TEACHER.id, code: "Renewal" });
  test.after(async () => {
    await db.$transaction([
      db.pedagogicalProgress.deleteMany({ where: { enrollment: { classId } } }),
      db.enrollment.deleteMany({ where: { classId } }),
    ]);
    await cleanDashboardDatabase();
  });
  const entryDate = new Date("2084-02-01");
  const now = new Date("2084-06-15T12:00:00Z");
  await db.class.update({
    where: { id: classId },
    data: { scheduleType: "PERSONALIZED", sharedStageId: null },
  });
  const shared = await db.stage.findUniqueOrThrow({ where: { id: ids.stageId } });
  const individual = await db.stage.create({
    data: { trackId: shared.trackId, sequence: 2, internalCode: "E3", name: "Individual" },
  });
  const studentId = await seedStudent({ suffix: "Pending", createdAt: entryDate });
  await db.enrollment.create({
    data: {
      classId,
      studentId,
      entryDate,
      progressRecords: { create: { stageId: individual.id, startDate: entryDate } },
    },
  });
  await db.period.create({
    data: {
      name: TEST_PREFIX + "2085.1",
      startDate: new Date("2085-02-01"),
      endDate: new Date("2085-06-30"),
    },
  });
  const list = subject({
    now,
    nome: "lista_rematriculas",
    paths: ["dashboard.reenrollment", "semesterOrganization.students", "classes.list"],
  });
  await list.check("motivo", false);
  const dashboard = await caller(ADMIN, now).dashboard.reenrollment();
  const result = await list.read({ de: "2085-02-01", ate: "2085-02-01" });
  assert.equal(result.total, dashboard.totals.total);
  assert.equal(
    result.rows.filter((row) => row.situacao === "Pendente").length,
    dashboard.totals.pending,
  );
  const selected = await list.read({ aluno: list.token(studentId, "ALUNO") });
  assert.equal(dashboard.byStage.find((group) => group.id === individual.id)?.total, 1);
  assert.equal(selected.rows[0]?.estagio_atual, "E3");
  assert.equal(selected.rows[0]?.tem_proposta, false);
  assert.equal(selected.rows[0]?.resposta, "não publicada");
});

void it("keeps all 213 renewal rows available in pages when the model sees only a sample", () => {
  const result: Result = {
    name: "calcular",
    total: 213,
    cut: false,
    filters: {},
    columns: [{ name: "aluno", type: "text" }],
    rows: Array.from({ length: 213 }, (_value, index) => ({ aluno: "ALUNO_" + String(index + 1) })),
  };
  const aliases = new Aliases(createAliasBook(), new Map());
  assert.deepEqual(Reflect.get(view("r3", result), "tabela_paginada"), {
    result: "r3",
    linhas: 213,
  });
  const pages = [0, 100, 200].map((offset) =>
    page(
      { conversation: "test", result: "r3", columns: ["aluno"], offset, limit: 100 },
      { result, aliases },
    ),
  );
  assert.deepEqual(
    pages.map((item) => item.rows.length),
    [100, 100, 13],
  );
  assert.ok(pages.every((item) => item.total === 213));
});
