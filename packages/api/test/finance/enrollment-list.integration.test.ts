import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import {
  accountOf,
  chargeStatus,
  isCoveredByCredit,
  owedToday,
} from "@lazuli/domain/student-ledger";
import { siblingsFixture } from "../support/termination-fixture.js";
import { receive, scenario, type Scene } from "../support/restructure-scenario.js";

const DUE = "2025-12-10";
const now = new Date("2026-03-17T15:00:00Z");
const base = {
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
  lines: [["2026-12-10", 30_000]] as [string, number][],
};
void after(() => db.$disconnect());

const day = (text: string): Date => new Date(`${text}T00:00:00Z`);
async function registration(
  { tx }: Scene,
  input: { studentId: string; startsOn: string; endsOn: string; endedOn?: string },
): Promise<string> {
  const { studentId, startsOn, endsOn, endedOn } = input;
  const { id } = await tx.registration.create({
    data: {
      studentId,
      startsOn: day(startsOn),
      endsOn: day(endsOn),
      ...(endedOn && { endedOn: day(endedOn) }),
    },
  });
  return id;
}
async function newStudent({ tx }: Scene, fullName = "Sintético Avulso"): Promise<string> {
  const { id } = await tx.student.create({ data: { fullName, status: "ACTIVE" } });
  return id;
}
async function fee(
  { tx, payerId }: Scene,
  { registrationId, studentId }: { registrationId: string; studentId: string },
): Promise<void> {
  await tx.order.create({
    data: {
      kind: "ENROLLMENT_FEE",
      principalAmountCents: 5_000,
      startDate: day(DUE),
      dueDay: 10,
      installmentCount: 1,
      payerId,
      registrationId,
      beneficiaries: { create: { studentId } },
      installments: { create: { sequenceNumber: 1, amountCents: 5_000, dueDate: day(DUE) } },
    },
  });
}
type Options = Omit<Parameters<Scene["service"]["listEnrollments"]>[0], "page" | "now">;
const ids = async ({ service }: Scene, options: Options): Promise<string[]> => {
  const { rows } = await service.listEnrollments({ page: 1, now, ...options });
  return rows.map(({ id }) => id);
};

void test("an enrollment without a contract is on the list, with its charges", async () => {
  await scenario(base, async (scene) => {
    const studentId = await newStudent(scene);
    const id = await registration(scene, {
      studentId,
      startsOn: "2026-01-01",
      endsOn: "2027-01-01",
    });
    const { rows, total } = await scene.service.listEnrollments({ page: 1, now, studentId });
    assert.equal(total, 1);
    assert.deepEqual(
      rows.map((row) => [row.id, row.contractId, row.payer, row.startsOn, row.endsOn, row.status]),
      [[id, null, null, "2026-01-01", "2027-01-01", "SEM_SALDO"]],
    );
    assert.deepEqual(
      rows.map(({ enrollment }) => [enrollment?.agreed, enrollment?.classes]),
      [[false, []]],
    );

    await fee(scene, { registrationId: id, studentId });
    const late = await scene.service.listEnrollments({
      page: 1,
      now,
      studentId,
      status: "INADIMPLENTE",
    });
    assert.deepEqual(
      late.rows.map((row) => [row.id, row.status, row.overdueTodayCents, row.payer?.id]),
      [[id, "INADIMPLENTE", 5_000, scene.payerId]],
    );
    const { payerId } = scene;
    assert.deepEqual(await ids(scene, { payerId, missing: "CONTRACT" }), [id]);
    assert.deepEqual(await ids(scene, { query: "sintetico avulso", studentId }), [id]);
    assert.deepEqual(await ids(scene, { studentId, endsTo: "2025-12-31" }), []);
    assert.deepEqual(await ids(scene, { studentId, startsFrom: "2027-01-01" }), [id]);
    assert.deepEqual(await ids(scene, { studentId, status: "EM_DIA" }), []);
  });
});

void test("what is missing filters each enrollment, and a closed one waits for nothing", async () => {
  await scenario(base, async (scene) => {
    const { tx, contractId } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const waiting = await registration(scene, {
      studentId,
      startsOn: "2027-01-01",
      endsOn: "2027-06-30",
    });
    const closed = await registration(scene, {
      studentId,
      startsOn: "2024-01-01",
      endsOn: "2024-06-30",
      endedOn: "2024-03-01",
    });
    assert.deepEqual(await ids(scene, { studentId }), [waiting, contractId, closed]);
    assert.deepEqual(await ids(scene, { studentId, missing: "CONTRACT" }), [waiting]);
    const noClass = await ids(scene, { studentId, missing: "CLASS" });
    const page = await scene.service.studentLedger({ studentId, now });
    const expected = page.enrollments
      .filter(({ classes, endedOn }) => classes.length === 0 && !endedOn)
      .map((row) => row.contractId ?? row.id);
    assert.deepEqual(noClass.toSorted(), expected.toSorted());
    assert.ok(noClass.includes(waiting) && !noClass.includes(closed));
  });
});

void test("what was charged before the contract arrived is late with its enrollment", async () => {
  await scenario(base, async (scene) => {
    const { tx, contractId, service } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const id = await registration(scene, {
      studentId,
      startsOn: base.term[0],
      endsOn: base.term[1],
    });
    await tx.contract.update({ where: { id: contractId }, data: { registrationId: id } });
    await fee(scene, { registrationId: id, studentId });
    const { rows } = await service.listEnrollments({
      page: 1,
      now,
      studentId,
      status: "INADIMPLENTE",
    });
    assert.deepEqual(
      rows.map((row) => [row.id, row.enrollment?.id, row.status, row.overdueTodayCents]),
      [[contractId, id, "INADIMPLENTE", 5_000]],
    );
    assert.deepEqual(await ids(scene, { studentId, status: "EM_DIA" }), []);
  });
});

void test("the filters of the book to choose and of who renews keep exactly the lines that say so", async () => {
  await scenario(base, async (scene) => {
    const { tx, contractId, service } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const waiting = await registration(scene, {
      studentId,
      startsOn: "2027-01-01",
      endsOn: "2027-06-30",
    });
    const told = async (moment: Date): Promise<[string[], string[], string[], string[]]> => {
      const read = async (options: Options): ReturnType<typeof service.listEnrollments> =>
        service.listEnrollments({ page: 1, now: moment, studentId, ...options });
      const [all, toSet, toRenew] = [
        await read({}),
        await read({ materialState: "TO_SET" }),
        await read({ missing: "RENEWAL" }),
      ];
      return [
        all.rows.filter((row) => row.bookToSet).map(({ id }) => id),
        toSet.rows.map(({ id }) => id),
        all.rows.filter((row) => row.renewalPending).map(({ id }) => id),
        toRenew.rows.map(({ id }) => id),
      ];
    };
    // Without books or a class, nobody knows which one comes next.
    assert.deepEqual(await told(now), [[contractId], [contractId], [], []]);
    const slot = await tx.contractBook.create({ data: { contractId, semester: 2 } });
    const near = new Date("2026-12-01T15:00:00Z");
    assert.deepEqual(await told(near), [[contractId], [contractId], [contractId], [contractId]]);
    const { tracks } = await tx.productLine.create({
      data: {
        key: randomUUID(),
        name: "Linha",
        tracks: {
          create: {
            name: "Trilha",
            stages: { create: { name: "Um", internalCode: "U1", sequence: 1 } },
          },
        },
      },
      include: { tracks: { include: { stages: true } } },
    });
    await tx.contractBook.update({
      where: { contractId_semester: { contractId, semester: slot.semester } },
      data: { stageId: tracks[0]!.stages[0]!.id },
    });
    const filled = await told(near);
    assert.deepEqual(filled[1], []);
    assert.ok(!filled.flat().includes(waiting));
    // Ended, there is nothing left to choose.
    assert.deepEqual(await told(new Date("2027-02-01T15:00:00Z")), [[], [], [], []]);
  });
});

void test("renewal includes day 60 and excludes day 61 on the list and the student summary", async () => {
  await scenario(base, async ({ tx, contractId, service }) => {
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    for (const [date, expected] of [
      ["2026-10-31", []],
      ["2026-11-01", [contractId]],
    ] as const) {
      const moment = new Date(date + "T15:00:00Z");
      const options = { page: 1, now: moment, studentId };
      const summary = await service.studentSummary({ studentId, now: moment });
      const all = await service.listEnrollments(options);
      const filtered = await service.listEnrollments({ ...options, missing: "RENEWAL" });
      assert.deepEqual(
        summary.pendingRenewals.map(({ id }) => id),
        expected,
      );
      assert.deepEqual(
        all.rows.map((row) => [row.id, row.renewalPending]),
        [[contractId, expected.length > 0]],
      );
      assert.equal(filtered.total, expected.length);
      assert.deepEqual(
        filtered.rows.map(({ id }) => id),
        expected,
      );
    }
  });
});

void test("paginates students without splitting their separate registrations", async () => {
  await scenario(base, async (scene) => {
    const first = await newStudent(scene, "Paginação um");
    const second = await newStudent(scene, "Paginação dois");
    const earlier = await registration(scene, {
      studentId: first,
      startsOn: "2026-01-01",
      endsOn: "2026-05-31",
    });
    const later = await registration(scene, {
      studentId: first,
      startsOn: "2026-07-01",
      endsOn: "2026-12-31",
    });
    const other = await registration(scene, {
      studentId: second,
      startsOn: "2026-01-01",
      endsOn: "2026-06-30",
    });
    for (const [page, studentId, expected] of [
      [1, first, [later, earlier]],
      [2, second, [other]],
    ] as const) {
      const list = await scene.service.listEnrollments({
        page,
        pageSize: 1,
        query: "Paginação",
        missing: "CONTRACT",
        now,
      });
      const ledger = await scene.service.studentLedger({ studentId, now });
      assert.equal(list.total, 2);
      assert.deepEqual(
        list.rows.map((row) => row.id),
        expected,
      );
      assert.deepEqual(
        list.rows.map((row) => row.enrollment?.id).toSorted(),
        ledger.enrollments.map((row) => row.id).toSorted(),
      );
    }
  });
});

void test("a class already on the sheet is not missing before the link is saved", async () => {
  await scenario(base, async ({ tx, service, contractId }) => {
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const { classId } = await siblingsFixture(tx);
    const stay = await tx.enrollment.create({
      data: { studentId, classId, entryDate: day("2026-01-05") },
    });
    const ledger = await service.studentLedger({ studentId, now });
    const all = await service.listEnrollments({ studentId, page: 1, now });
    assert.equal(all.total, 1);
    assert.deepEqual(
      ledger.enrollments[0]?.classes.map(({ id }) => id),
      [stay.id],
    );
    assert.deepEqual(
      all.rows.map((row) => [row.id, row.enrollment?.classes]),
      [[contractId, ledger.enrollments[0]?.classes]],
    );
    const missing = await service.listEnrollments({ studentId, page: 1, now, missing: "CLASS" });
    assert.equal(missing.total, 0);
    assert.deepEqual(missing.rows, []);
    assert.equal(await tx.registrationEnrollment.count({ where: { enrollmentId: stay.id } }), 0);
  });
});

void test("a past due installment covered entirely by credit owes nothing on the sheet and list", async () => {
  await scenario(
    {
      ...base,
      lines: [
        [DUE, 5000],
        ["2026-01-10", 3000],
      ],
    },
    async ({ tx, service, payerId, contractId, ids: lines }) => {
      const [source, target] = lines;
      assert.ok(source && target);
      const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      await tx.paymentEntry.create({
        data: {
          payerId,
          date: day(DUE),
          method: "PIX",
          amountCents: 8000,
          allocations: {
            create: [
              { installmentId: source, amountCents: 5000 },
              { installmentId: target, creditFromId: source, amountCents: 3000 },
            ],
          },
        },
      });
      const ledger = await service.studentLedger({ studentId, now });
      const charge = ledger.charges.find((row) => row.id === target);
      assert.ok(charge);
      assert.ok(isCoveredByCredit(accountOf(ledger, charge)));
      const owed = ledger.charges.reduce(
        (sum, row) => sum + owedToday(accountOf(ledger, row), ledger.today),
        0,
      );
      assert.equal(owed, 0);
      const options = { now, page: 1, studentId };
      const paid = await service.listEnrollments({ ...options, status: "QUITADO" });
      assert.equal(paid.total, 1);
      assert.deepEqual(
        paid.rows.map((row) => [row.id, row.status, row.overdueTodayCents]),
        [[contractId, "QUITADO", owed]],
      );
      const late = await service.listEnrollments({ ...options, status: "INADIMPLENTE" });
      assert.equal(late.total, 0);
      assert.deepEqual(late.rows, []);
    },
  );
});

void test("the list includes the balance still owed today after a partial receipt", async () => {
  await scenario({ ...base, lines: [[DUE, 30_000]] }, async (scene) => {
    const { tx, contractId, service } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const [id] = scene.ids;
    assert.ok(id);
    await receive(scene, { id, date: DUE, cents: 10_000 });
    const ledger = await service.studentLedger({ studentId, now });
    const charge = ledger.charges.find((row) => row.id === id);
    assert.ok(charge);
    const account = accountOf(ledger, charge);
    assert.equal(chargeStatus(account, ledger.today), "partial");
    const owed = owedToday(account, ledger.today);
    assert.ok(owed > 20_000);
    const late = await service.listEnrollments({ page: 1, now, studentId, status: "INADIMPLENTE" });
    assert.equal(late.total, 1);
    assert.deepEqual(
      late.rows.map((row) => [row.id, row.status, row.overdueTodayCents]),
      [[contractId, "INADIMPLENTE", owed]],
    );
  });
});
