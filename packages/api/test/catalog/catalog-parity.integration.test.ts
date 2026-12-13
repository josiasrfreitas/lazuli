import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { db } from "@lazuli/db";

import { createCatalogClientForRequest, createCaller, type Context } from "@lazuli/api";

import {
  ADMIN,
  OTHER_TEACHER,
  TEACHER,
  TEST_PREFIX,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedSession,
  seedStudent,
} from "../support/dashboard-test-support.js";
import {
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";
import { PARITY_CASES, PARITY_SEMESTER } from "../support/catalog-parity.js";

/*
 * Mirrors parity: on real data, every `mirrors` item returns exactly the rows of the read it
 * mirrors, through the chat's own entry point, so the chat can never show a number that differs
 * from the existing screen.
 */

const now = new Date("2085-01-08T15:00:00Z");
const context: Context = { db, staffUser: ADMIN, now };

async function seedPedagogy(): Promise<void> {
  const productLine = await db.productLine.create({
    data: { key: "catalog_parity_line", name: `${TEST_PREFIX}Paridade`, status: "ACTIVE" },
  });
  const track = await db.track.create({
    data: { productLineId: productLine.id, name: `${TEST_PREFIX}Paridade`, status: "ACTIVE" },
  });
  const stage = await db.stage.create({
    data: {
      trackId: track.id,
      name: `${TEST_PREFIX}Paridade`,
      internalCode: "CATPAR",
      sequence: 1,
    },
  });
  const semester = await db.period.create({
    data: {
      name: PARITY_SEMESTER,
      startDate: new Date("2084-02-01T00:00:00.000Z"),
      endDate: new Date("2084-06-30T00:00:00.000Z"),
    },
  });
  const classes = [
    await seedClass({
      code: "PAR-A",
      teacherId: TEACHER.id,
      semesterId: semester.id,
      stageId: stage.id,
    }),
    await seedClass({
      code: "PAR-B",
      teacherId: OTHER_TEACHER.id,
      semesterId: semester.id,
      stageId: stage.id,
    }),
  ];
  // Three calls with one absence give fractional rates, so a rounding item would fail.
  const days = ["2084-03-05", "2084-03-12", "2084-03-19"] as const;
  const sessions = new Map<string, string>();
  for (const classId of classes)
    for (const day of days)
      sessions.set(
        `${classId} ${day}`,
        await seedSession({
          classId,
          date: day,
          attendanceConfirmedAt: new Date(`${day}T20:00:00Z`),
        }),
      );
  // Births before today keep the students adults (no guardian needed); one has no birth date.
  const births = [null, "1990-01-01", "1960-01-01"];
  for (const [index, birth] of births.entries()) {
    const studentId = await seedStudent({
      suffix: `Paridade ${index}`,
      createdAt: new Date("2083-12-01"),
    });
    if (birth !== null)
      await db.student.update({ where: { id: studentId }, data: { birthDate: new Date(birth) } });
    const classId = classes[index % 2]!;
    const enrollment = await db.enrollment.create({
      data: {
        classId,
        studentId,
        entryDate: new Date("2084-02-01"),
        progressRecords: { create: { stageId: stage.id, startDate: new Date("2084-02-01") } },
      },
    });
    for (const day of days)
      await db.attendance.create({
        data: {
          classSessionId: sessions.get(`${classId} ${day}`)!,
          enrollmentId: enrollment.id,
          status: index === 1 && day === days[1] ? "ABSENT" : "PRESENT",
          recordedById: ADMIN.id,
        },
      });
  }
}

async function seedFinance(): Promise<void> {
  const order = await createInstallmentOrder({
    installmentCount: 3,
    dueDate: "2084-03-10",
    amountCents: 12_345,
  });
  const payment = await db.paymentEntry.create({
    data: {
      payerId: order.payerId,
      date: new Date("2084-04-02"),
      amountCents: 10_000,
      method: "PIX",
    },
  });
  await db.paymentAllocation.create({
    data: {
      paymentEntryId: payment.id,
      installmentId: order.installmentIds[0]!,
      amountCents: 10_000,
    },
  });
}

async function cleanPedagogy(): Promise<void> {
  const students = { student: { fullName: { startsWith: TEST_PREFIX } } };
  await db.attendance.deleteMany({ where: { enrollment: students } });
  await db.pedagogicalProgress.deleteMany({ where: { enrollment: students } });
  await db.enrollment.deleteMany({ where: students });
  await db.classSession.deleteMany({
    where: { class: { internalCode: { startsWith: TEST_PREFIX } } },
  });
  await db.class.deleteMany({ where: { internalCode: { startsWith: TEST_PREFIX } } });
  await db.period.deleteMany({ where: { name: PARITY_SEMESTER } });
  await db.stage.deleteMany({ where: { internalCode: "CATPAR" } });
  await db.track.deleteMany({ where: { name: `${TEST_PREFIX}Paridade` } });
  await db.productLine.deleteMany({ where: { key: "catalog_parity_line" } });
  await cleanDashboardDatabase();
}

void describe("catalog items that mirror an existing read", () => {
  void before(async () => {
    await cleanPedagogy();
    await cleanInstallmentsTestData();
    await ensureDashboardUsers();
    await seedPedagogy();
    await seedFinance();
  });

  void after(async () => {
    await cleanPedagogy();
    await cleanInstallmentsTestData();
    await db.$disconnect();
  });

  void it("refuses the next request after the same person loses administrative access", async () => {
    const first = createCatalogClientForRequest(context);
    const next = createCatalogClientForRequest({
      ...context,
      staffUser: { ...ADMIN, role: "TEACHER" },
    });
    const allowed = await first.run("receita_mensal");
    assert.equal(allowed.status, "ok");
    assert.deepEqual(await next.run("receita_mensal"), {
      status: "denied",
      dataClass: "administrative",
    });
  });

  for (const [key, cases] of Object.entries(PARITY_CASES))
    for (const parity of cases)
      void it(`returns exactly the mirrored read's rows: ${key}, ${parity.name}`, async () => {
        const expected = await parity.expected(createCaller(context));
        const result = await createCatalogClientForRequest(context).run(key, parity.input);

        assert.equal(result.status, "ok");
        const rows = result.status === "ok" ? result.rows : [];
        const measured = rows.map((row) =>
          Object.fromEntries(
            Object.keys(expected[0] ?? {}).map((name) => [name, row[name] ?? null]),
          ),
        );
        assert.ok(
          expected.some((row) =>
            Object.values(row).some((value) => typeof value === "number" && value > 0),
          ),
          "the seed produced no number",
        );
        assert.deepEqual(measured, expected);
      });
});
