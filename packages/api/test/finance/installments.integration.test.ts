import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { deriveInstallmentLedger } from "@lazuli/domain";
import { db } from "@lazuli/db";

import { ensureAdminUser } from "../support/finance-test-support.js";
import {
  allocateInstallment as allocate,
  cleanInstallmentsTestData,
  createFinancialRulesFixture,
  createInstallmentOrder as createOrder,
  createVisibilityFixture,
  INSTALLMENTS_NOW as NOW,
  INSTALLMENTS_PREFIX as PREFIX,
  PARTIAL_FIRST_CENTS,
  PARTIAL_SECOND_CENTS,
  readInstallments as read,
  TEN_THOUSAND_CENTS,
} from "../support/finance-installments-test-support.js";

const PAGE_SIZE = 10;
const RESULT_COUNT = 26;
const LAST_PAGE_RESULT_COUNT = RESULT_COUNT - PAGE_SIZE * 2;
const LITERAL_BALANCE_CENTS = 6000;
const FILTER_DUE_DATE = "2026-04-10";
const OVERDUE_DUE_DATE = "2026-02-28";
const FILTER_AMOUNT_CENTS = 15_000;

void describe("finance installments query", { concurrency: 1 }, () => {
  void before(async () => {
    await db.$connect();
  });

  void beforeEach(async () => {
    await cleanInstallmentsTestData();
    await ensureAdminUser();
  });

  void after(async () => {
    await cleanInstallmentsTestData();
    await db.$disconnect();
  });

  registerPaginationTest();
  registerFinancialRulesTest();
  void it("filters waived and adjusted installments and follows the Sao Paulo month change", async () => {
    const { waivedId, zeroExpectedId, paidId } = await createFinancialRulesFixture();
    const {
      installmentIds: [due],
    } = await createOrder({ dueDate: "2026-03-01" });
    assert.ok(due);
    const cases: (Pick<
      Parameters<typeof deriveInstallmentLedger>[0],
      "dueDate" | "waivedAt" | "adjustments" | "allocations"
    > & { id: string })[] = [
      {
        id: waivedId,
        dueDate: OVERDUE_DUE_DATE,
        waivedAt: NOW,
        adjustments: [],
        allocations: [{ amountCents: TEN_THOUSAND_CENTS }],
      },
      {
        id: zeroExpectedId,
        dueDate: OVERDUE_DUE_DATE,
        waivedAt: null,
        adjustments: [{ amountCents: -TEN_THOUSAND_CENTS }],
        allocations: [],
      },
      { id: due, dueDate: "2026-03-01", waivedAt: null, adjustments: [], allocations: [] },
    ];
    for (const now of [new Date("2026-03-01T02:59:59Z"), new Date("2026-03-01T03:00:00Z")]) {
      for (const item of cases) {
        const oracle = deriveInstallmentLedger({
          ...item,
          amountCents: TEN_THOUSAND_CENTS,
          orderCancelledAt: null,
          now,
        });
        const result = await read({ now, statuses: [oracle.status] });
        const expected: string[] =
          item.id === zeroExpectedId ? [zeroExpectedId, paidId] : [item.id];
        assert.equal(result.total, expected.length);
        assert.deepEqual(
          result.rows.map((row) => row.installmentId).toSorted(),
          expected.toSorted(),
        );
        const row = result.rows.find(({ installmentId }) => installmentId === item.id);
        assert.equal(row?.status, oracle.status);
        assert.equal(row?.collectibleBalanceCents, oracle.collectibleRemainingCents);
        assert.equal(row?.overdueDays, oracle.overdueDays);
      }
    }
  });
  registerFlatTotalsTest();
  registerOrderingTest();
  registerSearchTest();
  registerCivilDateTest();
  registerVisibilityTest();
  registerCombinedFiltersTest();
  registerOriginTest();
  registerStudentScopeTest();
});

function registerCombinedFiltersTest(): void {
  void it("combines situation, due date and original amount before totals and pagination", async () => {
    const matching = await createOrder({
      dueDate: FILTER_DUE_DATE,
      amountCents: FILTER_AMOUNT_CENTS,
    });
    await createOrder({ dueDate: FILTER_DUE_DATE, amountCents: 5000 });
    await createOrder({ dueDate: OVERDUE_DUE_DATE, amountCents: FILTER_AMOUNT_CENTS });

    const result = await read({
      page: 1,
      statuses: ["UPCOMING"],
      dueFrom: FILTER_DUE_DATE,
      dueTo: FILTER_DUE_DATE,
      amountFromCents: 10_000,
    });

    assert.deepEqual(
      result.rows.map((row) => row.installmentId),
      matching.installmentIds,
    );
    assert.equal(result.total, 1);
    assert.equal(result.pageCount, 1);
    assert.deepEqual(result.counts, { all: 1, paid: 0, overdue: 0 });
  });
}

function registerOriginTest(): void {
  void it("returns each historical order kind in flat and payer-grouped views", async () => {
    const kinds = ["TUITION", "ENROLLMENT_FEE", "MATERIAL", "OTHER"] as const;
    const records = await Promise.all(
      kinds.map(async (kind) => ({
        kind,
        fixture: await createOrder({ kind, dueDate: "2026-02-28" }),
      })),
    );
    const fixtures = records.map((record) => record.fixture);
    const payerId = fixtures[0]?.payerId;
    assert.ok(payerId);
    await db.order.updateMany({
      where: { id: { in: fixtures.slice(1).map((fixture) => fixture.orderId) } },
      data: { payerId },
    });
    const material = fixtures[2];
    assert.ok(material?.installmentIds[0]);
    await allocate({
      payerId,
      installmentId: material.installmentIds[0],
      amounts: [TEN_THOUSAND_CENTS],
    });

    const expected = new Map(records.map(({ kind, fixture }) => [fixture.orderId, kind]));
    const all = await read({ view: "all" });
    assert.deepEqual(new Map(all.rows.map((row) => [row.orderId, row.origin])), expected);
    const filtered = await read({ view: "all", origins: ["MATERIAL"] });
    assert.deepEqual(
      filtered.rows.map((row) => row.orderId),
      [material.orderId],
    );
    assert.equal(filtered.total, 1);
    assert.deepEqual(filtered.counts, { all: 1, paid: 1, overdue: 0 });
    const paid = await read({ view: "paid" });
    assert.deepEqual(
      paid.rows.map((row) => row.origin),
      ["MATERIAL"],
    );
    const overdue = await read({ view: "overdue" });
    assert.equal(overdue.groups.length, 1);
    assert.equal(overdue.groups[0]?.payer.id, payerId);
    assert.deepEqual(
      new Map(overdue.groups[0]?.rows.map((row) => [row.orderId, row.origin])),
      new Map(
        fixtures
          .filter((fixture) => fixture.orderId !== material.orderId)
          .map((fixture) => [fixture.orderId, expected.get(fixture.orderId)]),
      ),
    );
    const filteredOverdue = await read({ view: "overdue", origins: ["TUITION"] });
    assert.equal(filteredOverdue.total, 1);
    assert.deepEqual(
      filteredOverdue.groups[0]?.rows.map((row) => row.origin),
      ["TUITION"],
    );
  });
}

function registerPaginationTest(): void {
  void it("paginates 26 tied rows at the requested size without duplicates and preserves totals past the end", async () => {
    const fixture = await createOrder({ installmentCount: RESULT_COUNT, dueDate: FILTER_DUE_DATE });

    const first = await read({ page: 1, pageSize: PAGE_SIZE });
    const second = await read({ page: 2, pageSize: PAGE_SIZE });
    const third = await read({ page: 3, pageSize: PAGE_SIZE });
    const beyond = await read({ page: 4, pageSize: PAGE_SIZE });
    const returnedIds = [...first.rows, ...second.rows, ...third.rows].map(
      (row) => row.installmentId,
    );
    const expectedIds = await db.$kysely
      .selectFrom("Installment")
      .select("id")
      .where("order_id", "=", fixture.orderId)
      .orderBy("id", "asc")
      .execute();

    assert.equal(first.rows.length, PAGE_SIZE);
    assert.equal(second.rows.length, PAGE_SIZE);
    assert.equal(third.rows.length, LAST_PAGE_RESULT_COUNT);
    assert.deepEqual(
      returnedIds,
      expectedIds.map((row) => row.id),
    );
    assert.equal(new Set(returnedIds).size, RESULT_COUNT);
    assert.deepEqual(
      {
        total: beyond.total,
        pageCount: beyond.pageCount,
        rows: beyond.rows,
        counts: beyond.counts,
      },
      {
        total: RESULT_COUNT,
        pageCount: 3,
        rows: [],
        counts: { all: RESULT_COUNT, paid: 0, overdue: 0 },
      },
    );
  });
}

function registerFinancialRulesTest(): void {
  void it("matches domain finance rules without multiplying adjustments, payments, or beneficiaries", async () => {
    const fixture = await createFinancialRulesFixture();
    const result = await read({ page: 1 });
    const partial = result.rows.find((row) => row.installmentId === fixture.partialId);
    const oracle = deriveInstallmentLedger({
      amountCents: TEN_THOUSAND_CENTS,
      dueDate: OVERDUE_DUE_DATE,
      waivedAt: null,
      orderCancelledAt: null,
      adjustments: [{ amountCents: -400 }, { amountCents: -600 }],
      allocations: [{ amountCents: PARTIAL_FIRST_CENTS }, { amountCents: PARTIAL_SECOND_CENTS }],
      now: NOW,
    });

    assert.deepEqual(
      partial && {
        expected: partial.expectedAmountCents,
        paid: partial.paidAmountCents,
        balance: partial.collectibleBalanceCents,
        status: partial.status,
        overdueDays: partial.overdueDays,
      },
      {
        expected: oracle.currentExpectedCents,
        paid: oracle.paidAmountCents,
        balance: oracle.collectibleRemainingCents,
        status: oracle.status,
        overdueDays: oracle.overdueDays,
      },
    );
    assert.equal(partial?.collectibleBalanceCents, LITERAL_BALANCE_CENTS);
    assert.equal(partial?.beneficiaries.length, 1);
    assert.deepEqual(result.counts, { all: 4, paid: 2, overdue: 1 });

    const paidView = await read({ view: "paid", page: 1 });
    assert.deepEqual(
      new Set(paidView.rows.map((row) => row.installmentId)),
      new Set([fixture.paidId, fixture.zeroExpectedId]),
    );
    const waived = result.rows.find((row) => row.installmentId === fixture.waivedId);
    assert.deepEqual(
      { status: waived?.status, balance: waived?.collectibleBalanceCents },
      { status: "WAIVED", balance: 0 },
    );
  });
}

function registerOrderingTest(): void {
  void it("orders overdue, open, and closed ranges by their contractual due-date directions", async () => {
    const overdueEarlier = await createOrder({ dueDate: "2026-01-10" });
    const overdueLater = await createOrder({ dueDate: "2026-02-10" });
    const openEarlier = await createOrder({ dueDate: "2026-03-10" });
    const openLater = await createOrder({ dueDate: FILTER_DUE_DATE });
    const paidLater = await createOrder({ dueDate: "2025-12-10" });
    const waivedEarlier = await createOrder({ dueDate: "2025-11-10" });
    const paidId = paidLater.installmentIds[0];
    const waivedId = waivedEarlier.installmentIds[0];
    assert.ok(paidId && waivedId);
    await allocate({
      payerId: paidLater.payerId,
      installmentId: paidId,
      amounts: [TEN_THOUSAND_CENTS],
    });
    await db.installment.update({
      where: { id: waivedId },
      data: { waivedAt: NOW, waivedReason: "isenção" },
    });

    const result = await read({});

    assert.deepEqual(
      result.rows.map((row) => row.installmentId),
      [
        overdueEarlier.installmentIds[0],
        overdueLater.installmentIds[0],
        openEarlier.installmentIds[0],
        openLater.installmentIds[0],
        paidId,
        waivedId,
      ],
    );
  });
}

function registerSearchTest(): void {
  void it("searches literal wildcards and visible beneficiary names while excluding historical beneficiaries", async () => {
    const matching = await createOrder({
      payerName: "Pagador 100%_Real",
      beneficiaryNames: ["Aluna Agulha"],
    });
    await createOrder({ payerName: "Pagador 100ABCXReal", beneficiaryNames: ["Outra Pessoa"] });
    const hiddenStudent = await db.student.create({
      data: { fullName: `${PREFIX}Nome Oculto`, status: "ACTIVE" },
    });
    await db.orderBeneficiary.create({
      data: { orderId: matching.orderId, studentId: hiddenStudent.id, deletedAt: NOW },
    });

    const byWildcard = await read({ search: "%_" });
    const byBeneficiary = await read({ search: "aGuLhA" });
    const byHiddenBeneficiary = await read({ search: "Nome Oculto" });

    assert.deepEqual(
      byWildcard.rows.map((row) => row.orderId),
      [matching.orderId],
    );
    assert.deepEqual(
      byBeneficiary.rows[0]?.beneficiaries.map((beneficiary) => beneficiary.fullName),
      [`${PREFIX}Aluna Agulha`],
    );
    assert.equal(byHiddenBeneficiary.total, 0);
  });
}

function registerCivilDateTest(): void {
  void it("uses the Sao Paulo civil date across a UTC month boundary", async () => {
    const fixture = await createOrder({ installmentCount: 2, dueDate: "2026-03-31" });
    const yesterdayId = fixture.installmentIds[1];
    assert.ok(yesterdayId);
    await db.installment.update({
      where: { id: yesterdayId },
      data: { dueDate: new Date("2026-03-30T00:00:00.000Z") },
    });

    const result = await read({ now: new Date("2026-04-01T02:30:00.000Z") });
    const today = result.rows.find((row) => row.installmentId === fixture.installmentIds[0]);
    const yesterday = result.rows.find((row) => row.installmentId === yesterdayId);

    assert.deepEqual(
      { status: today?.status, overdueDays: today?.overdueDays },
      { status: "DUE_THIS_MONTH", overdueDays: 0 },
    );
    assert.deepEqual(
      { status: yesterday?.status, overdueDays: yesterday?.overdueDays },
      { status: "OVERDUE", overdueDays: 1 },
    );
  });
}

function registerVisibilityTest(): void {
  void it("excludes deleted installments, orders, payers, adjustments, allocations, payments, links, and students", async () => {
    const fixture = await createVisibilityFixture();
    const result = await read({});
    const activeRow = result.rows.find((row) => row.orderId === fixture.activeOrderId);
    const returnedOrderIds = new Set(result.rows.map((row) => row.orderId));

    assert.deepEqual(
      fixture.excludedOrderIds.filter((orderId) => returnedOrderIds.has(orderId)),
      [],
    );
    assert.deepEqual(
      { expected: activeRow?.expectedAmountCents, paid: activeRow?.paidAmountCents },
      { expected: TEN_THOUSAND_CENTS, paid: 0 },
    );
    assert.deepEqual(
      activeRow?.beneficiaries.map((row) => row.fullName),
      [`${PREFIX}Ativa`],
    );
  });
}

function registerFlatTotalsTest(): void {
  void it("preserves flat discriminants and totals for all and paid", async () => {
    await createFinancialRulesFixture();
    const all = await read({});
    const paid = await read({ view: "paid" });
    assert.deepEqual(
      { view: all.view, total: all.total, pages: all.pageCount },
      { view: "all", total: 4, pages: 1 },
    );
    assert.deepEqual(
      { view: paid.view, total: paid.total, pages: paid.pageCount },
      { view: "paid", total: 2, pages: 1 },
    );
  });
}

function registerStudentScopeTest(): void {
  void it("scopes counts and shared-payer overdue groups to the exact student", async () => {
    const own = await createOrder({ beneficiaryNames: ["Profile target"], dueDate: "2026-02-10" });
    const sibling = await createOrder({
      beneficiaryNames: ["Profile sibling"],
      dueDate: "2026-02-10",
    });
    await db.order.update({ where: { id: sibling.orderId }, data: { payerId: own.payerId } });
    const studentId = own.studentIds[0]!;
    const all = await read({ studentId, search: "" });
    assert.equal(all.total, 1);
    assert.deepEqual(
      all.rows.map((row) => row.orderId),
      [own.orderId],
    );
    assert.deepEqual(all.counts, { all: 1, paid: 0, overdue: 1 });
    const overdue = await read({ studentId, search: "", view: "overdue" });
    assert.equal(overdue.groups.length, 1);
    assert.deepEqual(
      overdue.groups.flatMap((group) => group.rows.map((row) => row.orderId)),
      [own.orderId],
    );
    await db.orderBeneficiary.updateMany({
      where: { orderId: own.orderId },
      data: { deletedAt: new Date() },
    });
    const removed = await read({ studentId, search: "" });
    assert.equal(removed.total, 0);
    assert.deepEqual(removed.rows, []);
  });
}
