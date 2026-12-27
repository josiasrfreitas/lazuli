import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import { expectedOn, isPartial, remainingOf } from "@lazuli/domain/student-ledger";
import { studentLedgerSchema, type StudentLedger } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { giveBack, now, receive, scenario, type Scene } from "../support/restructure-scenario.js";

const lines: [string, number][] = [
  ["2025-12-31", 30_000],
  ["2026-01-31", 30_000],
  ["2026-02-28", 40_000],
];
const contract = {
  lines,
  interestPct: 2,
  discountPct: 10,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
};
const LARGE_COUNT = 60;
void after(() => db.$disconnect());

async function studentOf({ tx, contractId }: Scene): Promise<string> {
  const row = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  return row.studentId;
}
/** Reads through the real API and holds it to the format the page parses. */
async function read(scene: Scene): Promise<StudentLedger> {
  const studentId = await studentOf(scene);
  return studentLedgerSchema.parse(await scene.service.studentLedger({ studentId, now }));
}
const charge = (ledger: StudentLedger, id: string): StudentLedger["charges"][number] =>
  ledger.charges.find((row) => row.id === id)!;

/** The page works out from the parts alone what the server keeps as the balance. */
function assertSameBalance(ledger: StudentLedger): void {
  const [enrollment] = ledger.enrollments;
  for (const row of ledger.charges) {
    if (row.receipts.length === 0) continue;
    const owed = remainingOf(row, enrollment) + (row.settled?.pending ?? 0);
    assert.equal(owed, ledger.balances[row.id], row.id);
  }
}

/** Both the page and a real receipt ask for the same money on each day. */
async function assertSameQuote(
  scene: Scene,
  input: { id: string; on: string; roundingCents?: number },
): Promise<void> {
  const ledger = await read(scene);
  const later = new Date(`${input.on}T15:00:00Z`);
  const [quoted] = await scene.service.previewPayments(
    { date: input.on, items: [{ installmentId: input.id }] },
    later,
  );
  const row = charge(ledger, input.id);
  const { total } = expectedOn(row, ledger.enrollments[0], input.on);
  const asked = quoted!.line!.quote.settlementCents;
  assert.ok(
    Math.abs(total - asked) <= (input.roundingCents ?? 0),
    `${input.on}: ${total}, ${asked}`,
  );
}

async function attend(
  tx: TransactionClient,
  input: { studentId: string; entry: string; exit?: string },
): Promise<{ id: string; name: string }> {
  const suffix = randomUUID();
  const teacher = await tx.user.create({
    data: { id: randomUUID(), email: `${suffix}@example.org`, name: "Docente", role: "TEACHER" },
  });
  const entry = new Date(input.entry);
  const year = entry.getUTCFullYear();
  // Periods never overlap, so the one already there is used.
  const period =
    (await tx.period.findFirst({
      where: { startDate: { lte: entry }, endDate: { gte: entry } },
    })) ??
    (await tx.period.create({
      data: {
        name: suffix,
        startDate: new Date(Date.UTC(year, 0, 1)),
        endDate: new Date(Date.UTC(year, 5, 30)),
      },
    }));
  const { id } = await tx.enrollment.create({
    data: {
      student: { connect: { id: input.studentId } },
      entryDate: entry,
      ...(input.exit && { exitDate: new Date(input.exit), exitReason: "DROPPED" }),
      class: {
        create: {
          internalCode: suffix,
          teacherId: teacher.id,
          scheduleType: "PERSONALIZED",
          format: "IN_PERSON",
          semesterId: period.id,
          year,
          capacity: 8,
          portalClassName: suffix,
        },
      },
    },
  });
  return { id, name: suffix };
}

void test("a contract nobody saved as a registration keeps its id once it is saved", async () => {
  await scenario(contract, async (scene) => {
    const { tx, contractId } = scene;
    const [first] = (await read(scene)).enrollments;
    assert.deepEqual(first, {
      id: contractId,
      contractId,
      classes: [],
      agreed: true,
      start: "2025-12-01",
      end: "2026-12-31",
      endedOn: null,
      monthly: 10_001,
      former: [],
      rules: [
        { from: null, terms: { lateFee: 0, interest: 200, punctuality: 1_000, discount: null } },
      ],
      risk: false,
      credits: [],
    });
    await tx.registration.create({
      data: {
        id: contractId,
        studentId: await studentOf(scene),
        risk: true,
        contract: { connect: { id: contractId } },
      },
    });
    const saved = await read(scene);
    assert.deepEqual(saved.enrollments, [{ ...first, risk: true }]);
    assert.ok(saved.charges.every(({ enrollmentId }) => enrollmentId === contractId));
  });
});

void test("receipts explain the balance the server has, whatever they settled", async () => {
  await scenario(contract, async (scene) => {
    const [overdue, soon, later] = scene.ids as [string, string, string];
    const before = await read(scene);
    assert.equal(before.balances[overdue], 30_000);
    assert.equal(charge(before, overdue).settled, null);
    // The terms are money of each amount: 10% of 400 is not 10% of the contract's tuition.
    assert.deepEqual(charge(before, later).own, { interest: 800, punctuality: 4_000 });

    await receive(scene, { id: overdue, date: "2026-01-30" });
    await receive(scene, { id: soon, date: "2026-01-30" });
    const partial = await receive(scene, { id: later, date: "2026-01-30", cents: 10_000 });
    const ledger = await read(scene);
    assert.notEqual(ledger.version, before.version);
    assert.deepEqual(charge(ledger, overdue).settled, {
      punctual: 0,
      lateFee: 0,
      interest: 600,
      forgiven: 0,
      excess: 0,
      pending: 0,
    });
    assert.equal(charge(ledger, soon).settled?.punctual, 3_000);
    assert.equal(ledger.balances[later], 30_000);
    const [receipt] = charge(ledger, overdue).receipts;
    assert.deepEqual(ledger.details.payments[receipt!.id]?.proofs, []);
    assert.equal(ledger.details.payer?.id, scene.payerId);
    assert.deepEqual(ledger.details.contracts[scene.contractId], {
      payer: ledger.details.payer,
      signedOn: null,
      signatureVersion: 0,
      scholarshipPct: 0,
      scholarshipAgreement: null,
    });
    assertSameBalance(ledger);

    await giveBack(scene, partial);
    assert.deepEqual(charge(await read(scene), later), charge(before, later));
  });
});

void test("the page and the server ask for the same money on any day", async () => {
  await scenario({ ...contract, lines: [["2025-11-10", 35_000], ...lines] }, async (scene) => {
    const [oldest, overdue, soon] = scene.ids as [string, string, string];
    for (const id of [oldest, overdue, soon])
      for (const on of ["2026-01-30", "2026-01-31", "2026-02-01", "2026-03-17"])
        await assertSameQuote(scene, { id, on });
    // Less than the interest: what is missing of it is still owed, with the whole charge.
    await receive(scene, { id: oldest, date: "2026-01-20", cents: 500 });
    const row = charge(await read(scene), oldest);
    assert.ok(isPartial(row, undefined));
    assert.equal(row.settled?.interest, 500);
    assert.ok(row.settled.pending > 0);
    await receive(scene, { id: overdue, date: "2026-01-20", cents: 10_000 });
    assertSameBalance(await read(scene));
    for (const id of [oldest, overdue])
      // The server carries the fraction of a cent across the payment and rounds the sum once.
      for (const on of ["2026-01-30", "2026-03-17"])
        await assertSameQuote(scene, { id, on, roundingCents: 1 });
  });
});

void test("a percentage that is not a whole number of cents differs by a few at most", async () => {
  await scenario({ ...contract, lines: [["2025-11-10", 33_333]] }, async (scene) => {
    // 2% is 666.66 cents a month, which the page reads as 667.
    for (const on of ["2026-01-30", "2026-03-17", "2026-10-10"])
      await assertSameQuote(scene, { id: scene.ids[0]!, on, roundingCents: 4 });
  });
});

void test("forgiven charges, a late fee and money in excess still add up", async () => {
  await scenario(contract, async (scene) => {
    const [overdue, soon, later] = scene.ids as [string, string, string];
    await receive(scene, {
      id: overdue,
      date: "2026-01-30",
      charges: { forgiveCharges: true },
    });
    await receive(scene, { id: soon, date: "2026-01-30" });
    await receive(scene, { id: later, date: "2026-01-30" });
    // An amount lowered after it was paid leaves money to give back.
    await scene.tx.installmentAdjustment.create({
      data: { installmentId: later, type: "CORRECTION", amountCents: -5_000 },
    });
    const ledger = await read(scene);
    assert.equal(charge(ledger, later).own.discount, 5_000);
    assert.equal(charge(ledger, later).settled?.excess, 5_000);
    assertSameBalance(ledger);
  });
});

void test("classes follow the contract around them, and one without a contract stands alone", async () => {
  await scenario(contract, async (scene) => {
    const studentId = await studentOf(scene);
    const inside = await attend(scene.tx, { studentId, entry: "2026-02-01" });
    const left = await attend(scene.tx, {
      studentId,
      entry: "2025-01-10",
      exit: "2025-06-30",
    });
    const { enrollments, unlinkedClasses } = await read(scene);
    assert.deepEqual(unlinkedClasses, []);
    assert.deepEqual(
      enrollments.map(({ id, agreed, end, classes }) => [id, agreed, end, classes[0]?.id]),
      [
        [left.id, false, "2025-06-30", left.id],
        [scene.contractId, true, "2026-12-31", inside.id],
      ],
    );
    // A second contract at the same time: neither takes the class.
    await scene.tx.contract.create({
      data: {
        studentId,
        payerId: scene.payerId,
        startsOn: new Date("2026-01-01"),
        endsOn: new Date("2026-06-30"),
      },
    });
    const twice = await read(scene);
    assert.deepEqual(
      twice.unlinkedClasses.map((row) => row.id),
      [inside.id],
    );
    // Once staff say which one, there is no doubt left.
    await scene.tx.registration.create({
      data: {
        id: scene.contractId,
        studentId,
        contract: { connect: { id: scene.contractId } },
        enrollments: { create: { enrollmentId: inside.id } },
      },
    });
    const linked = await read(scene);
    assert.deepEqual(linked.unlinkedClasses, []);
    assert.equal(
      linked.enrollments.find((row) => row.id === scene.contractId)?.classes[0]?.id,
      inside.id,
    );
  });
});

void test("a registration without a contract holds its own charges and period", async () => {
  await scenario(contract, async (scene) => {
    const studentId = await studentOf(scene);
    const registration = await scene.tx.registration.create({
      data: { studentId, startsOn: new Date("2027-01-01"), endsOn: new Date("2027-06-30") },
    });
    const order = await scene.tx.order.create({
      data: {
        payerId: scene.payerId,
        registrationId: registration.id,
        kind: "ENROLLMENT_FEE",
        principalAmountCents: 9_000,
        startDate: new Date("2027-01-10"),
        dueDay: 10,
        beneficiaries: { create: { studentId } },
        installments: {
          create: {
            sequenceNumber: 1,
            amountCents: 9_000,
            dueDate: new Date("2027-01-10"),
            description: "Taxa combinada",
          },
        },
      },
      include: { installments: true },
    });
    const ledger = await read(scene);
    const own = ledger.enrollments.find((row) => row.id === registration.id)!;
    assert.deepEqual(
      [own.agreed, own.contractId, own.start, own.end, own.rules],
      [false, null, "2027-01-01", "2027-06-30", []],
    );
    const fee = charge(ledger, order.installments[0]!.id);
    assert.deepEqual(
      [fee.enrollmentId, fee.description, fee.kind, fee.own],
      [registration.id, "Taxa combinada", "ENROLLMENT_FEE", {}],
    );
    await assert.rejects(
      scene.tx.order.create({
        data: {
          contractId: scene.contractId,
          registrationId: registration.id,
          kind: "OTHER",
          principalAmountCents: 1_000,
          startDate: new Date("2027-01-10"),
          dueDay: 10,
        },
      }),
      /Order_registration_without_contract_check/,
    );
  });
});

void test("sixty charges are read in one statement and well within the limit", async (t) => {
  const many = Array.from({ length: LARGE_COUNT }, (_, index): [string, number] => [
    new Date(Date.UTC(2026, 1 + index, 10)).toISOString().slice(0, 10),
    30_000,
  ]);
  await scenario({ ...contract, lines: many }, async (scene) => {
    for (const id of scene.ids.slice(0, 5)) await receive(scene, { id, date: "2026-01-30" });
    const studentId = await studentOf(scene);
    let statements = 0;
    const counted = new Proxy(scene.tx, {
      get(target, key: keyof TransactionClient) {
        statements += 1;
        const value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const started = performance.now();
    const ledger = await finance(counted, studentId).studentLedger({ studentId, now });
    const elapsed = performance.now() - started;
    t.diagnostic(`${elapsed.toFixed(0)} ms`);
    assert.equal(ledger.charges.length, LARGE_COUNT);
    assert.equal(statements, 1);
    assert.ok(elapsed < 300, `${elapsed} ms`);
  });
});
