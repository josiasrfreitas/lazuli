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
  const studentId = await seedStudent({ suffix: "Pending", createdAt: entryDate });
  await db.enrollment.create({
    data: {
      classId,
      studentId,
      entryDate,
      progressRecords: { create: { stageId: ids.stageId, startDate: entryDate } },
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
  const selected = await list.read({ aluno: list.token(studentId) });
  assert.equal(selected.rows[0]?.tem_proposta, false);
  assert.equal(selected.rows[0]?.resposta, "não publicada");
});
