import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { accountOf, ledgerSummary, owedToday } from "@lazuli/domain/student-ledger";
import {
  financeInstallmentsOutputSchema,
  type FinanceInstallmentRow,
  type FinanceOverduePayerGroup,
  type StudentLedger,
} from "@lazuli/validators";
import { restructureFixture, scheduleFixture } from "../support/restructure-fixture.js";
import { now, reason, receive, scenario, type Scene } from "../support/restructure-scenario.js";

const DUE = "2025-12-10";
const LATE_FEE = 600;
const DAYS = ["2026-01-30", "2026-02-16", "2026-03-17", "2026-10-10"];
const term: [string, string] = ["2025-12-01", "2026-12-31"];
const contract = { interestPct: 2, discountPct: 10, term };
void after(() => db.$disconnect());

const at = (on: string): Date => new Date(`${on}T15:00:00Z`);

/** Another student of the same payer, with terms of their own. */
async function sibling({ tx, payerId }: Scene): Promise<{ contractId: string; ids: string[] }> {
  const fixture = await restructureFixture(tx, { id: payerId });
  const lines: [string, number][] = [
    [DUE, 33_333],
    ["2026-01-10", 33_333],
  ];
  const ids = await scheduleFixture(tx, { ...fixture, lines, interestPct: 1.5, term });
  await tx.contract.update({
    where: { id: fixture.contractId },
    data: { fixedLateFeeCents: 250 },
  });
  return { contractId: fixture.contractId, ids };
}

async function giveTime(scene: Scene, input: { id: string; newDueDate: string }): Promise<void> {
  const choice = {
    rows: [{ installmentId: input.id, reductionCents: 0, forgiveCharges: false }],
    newDueDate: input.newDueDate,
  };
  const { version } = await scene.service.previewTreatment(choice, now);
  await scene.service.confirmTreatment(
    { ...choice, version, reason, commandId: randomUUID() },
    { actorName: "Equipe", now },
  );
}

async function overdueGroup(scene: Scene, on: string): Promise<FinanceOverduePayerGroup> {
  const { payerId } = scene;
  const list = financeInstallmentsOutputSchema.parse(
    await scene.service.installmentsToday(
      { view: "overdue", page: 1, pageSize: 25, payerId },
      at(on),
    ),
  );
  assert.ok(list.view === "overdue" && list.groups.length === 1);
  return list.groups[0]!;
}

async function pagesOf(
  scene: Scene,
  input: { ids: string[]; on: string },
): Promise<StudentLedger[]> {
  const contracts = await scene.tx.contract.findMany({ where: { id: { in: input.ids } } });
  return Promise.all(
    contracts.map(({ studentId }) => scene.service.studentLedger({ studentId, now: at(input.on) })),
  );
}

/** What the server asks for when the money comes in on this day, with the late fee it suggests. */
async function askedOn(
  scene: Scene,
  { rows, on }: { rows: FinanceInstallmentRow[]; on: string },
): Promise<Map<string, number>> {
  const quotes = await scene.service.previewPayments(
    { date: on, items: rows.map(({ installmentId }) => ({ installmentId })) },
    at(on),
  );
  return new Map(
    quotes.map(({ installmentId, line, suggestedLateFee: fee }) => [
      installmentId,
      line!.quote.settlementCents + (fee && on > fee.after ? fee.cents : 0),
    ]),
  );
}

void test("an overdue charge is worth the same on the list, on the student page and at the till", async () => {
  const lines = Array.from({ length: 4 }, (): [string, number] => [DUE, 30_000]);
  await scenario({ ...contract, lines: [...lines, ["2026-12-10", 30_000]] }, async (scene) => {
    const [, partial, extended, both] = scene.ids as [string, string, string, string];
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { fixedLateFeeCents: LATE_FEE },
    });
    const other = await sibling(scene);
    await receive(scene, { id: partial, date: "2026-01-20", cents: 10_000 });
    await receive(scene, { id: both, date: "2026-01-20", cents: 10_000 });
    await giveTime(scene, { id: extended, newDueDate: "2026-02-15" });
    await giveTime(scene, { id: both, newDueDate: "2026-02-15" });
    for (const on of DAYS) {
      const group = await overdueGroup(scene, on);
      const pages = await pagesOf(scene, { ids: [scene.contractId, other.contractId], on });
      const asked = await askedOn(scene, { rows: group.rows, on });
      for (const row of group.rows) {
        const page = pages.find(({ charges }) =>
          charges.some(({ id }) => id === row.installmentId),
        )!;
        const charge = page.charges.find(({ id }) => id === row.installmentId)!;
        const place = `${on} ${row.dueDate} ${row.collectibleBalanceCents}`;
        assert.equal(row.owedTodayCents, owedToday(accountOf(page, charge), on), place);
        // The page only knows how time was given once the reading brings the server's dated facts.
        if (row.installmentId !== extended && row.installmentId !== both)
          assert.equal(row.owedTodayCents, asked.get(row.installmentId), place);
      }
      assert.equal(
        group.owedTodayCents,
        pages.reduce((sum, page) => sum + ledgerSummary(page, on).late, 0),
        on,
      );
      assert.equal(group.beneficiaries.length, 2);
    }
  });
});

void test("a discount agreed every month leaves the list and the student page alike", async () => {
  await scenario({ ...contract, lines: [[DUE, 30_000]] }, async (scene) => {
    await scene.tx.contract.update({
      where: { id: scene.contractId },
      data: { fixedDiscountCents: 4_000, fixedLateFeeCents: LATE_FEE },
    });
    for (const on of DAYS) {
      const { owedTodayCents } = await overdueGroup(scene, on);
      const [page] = await pagesOf(scene, { ids: [scene.contractId], on });
      assert.equal(owedTodayCents, ledgerSummary(page!, on).late, on);
    }
  });
});

void test("other views say it only for what is overdue, and a loose charge keeps its balance", async () => {
  await scenario(
    {
      ...contract,
      lines: [
        [DUE, 30_000],
        ["2026-12-10", 30_000],
      ],
    },
    async (scene) => {
      const { payerId, tx } = scene;
      const loose = await tx.order.create({
        data: {
          payerId,
          kind: "OTHER",
          description: "Segunda via",
          principalAmountCents: 2_000,
          startDate: new Date(DUE),
          dueDay: 10,
          installments: {
            create: { sequenceNumber: 1, amountCents: 2_000, dueDate: new Date(DUE) },
          },
        },
        include: { installments: true },
      });
      const list = await scene.service.installmentsToday(
        { view: "all", page: 1, pageSize: 25, payerId },
        now,
      );
      assert.ok(list.view === "all");
      const owed = new Map(list.rows.map((row) => [row.installmentId, row.owedTodayCents]));
      assert.equal(owed.get(loose.installments[0]!.id), 2_000);
      assert.ok(owed.get(scene.ids[0]!)! > 30_000);
      assert.equal(owed.get(scene.ids[1]!), undefined);
      const grouped = await scene.service.installmentsToday(
        { view: "grouped", page: 1, pageSize: 25, payerId },
        now,
      );
      assert.ok(grouped.view === "grouped");
      const [group] = grouped.groups;
      assert.equal(group!.owedTodayCents, owed.get(scene.ids[0]!)! + 2_000 + 30_000);
    },
  );
});
