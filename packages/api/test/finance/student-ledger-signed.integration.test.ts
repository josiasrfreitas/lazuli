import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { editCharge, editMany, shiftTuition } from "@lazuli/domain/student-ledger";
import { saveSignature } from "../../src/finance/internal/signature.js";
import { assertSaves } from "../support/ledger-saves.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());
const TODAY = "2026-01-30";
const run = (work: (page: LedgerPage, scene: Scene) => Promise<void>): Promise<void> =>
  scenario(
    {
      lines: [
        ["2026-02-10", 30_000],
        ["2026-03-10", 30_000],
        ["2026-04-10", 30_000],
      ],
      interestPct: 2,
      discountPct: 10,
      term: ["2025-12-01", "2026-12-30"],
    },
    async (scene) => work(await ledgerPage(scene), scene),
  );
const signedOf = (page: LedgerPage): unknown =>
  Object.values(page.ledger.details.contracts)[0]!.signedPlan;

void test("a signed contract keeps what was signed and says when the plan is another", async () => {
  await run(async (page, { tx, contractId, ids, service }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    const sign = async (signedOn: string | null, version: number): Promise<void> => {
      await saveSignature(tx, { contractId, signedOn, version, actorId });
      await page.reload();
    };
    await sign("2025-12-01", 0);
    assert.equal(signedOf(page), null);
    const signed = { count: 3, totalCents: 90_000, endsOn: "2026-12-30" };
    const edited = editCharge(page.ledger, {
      id: ids[2]!,
      fields: { cents: 50_000, due: "2027-01-10" },
      today: TODAY,
    });
    await assertSaves(page, edited.ledger);
    assert.deepEqual(signedOf(page), signed);
    assert.equal(page.ledger.enrollments[0]!.end, "2026-12-30");
    const summary = await service.studentSummary({ studentId: page.studentId, now });
    assert.deepEqual(summary.contracts[0]!.signature, { date: "2025-12-01", signedPlan: signed });
    assert.deepEqual(
      summary.contracts[0]!.draftTerms!.tuitionInstallmentsCents,
      [30_000, 30_000, 50_000],
    );
    await page.revert(page.ledger.changes.at(-1)!.id);
    assert.equal(signedOf(page), null);
    const shifted = shiftTuition(page.ledger, {
      enrollmentId: page.ledger.enrollments[0]!.id,
      months: 2,
      today: TODAY,
    });
    await assertSaves(page, shifted!.ledger);
    assert.equal(page.ledger.enrollments[0]!.end, "2027-02-28");
    assert.deepEqual(signedOf(page), signed);
    const back = shiftTuition(page.ledger, {
      enrollmentId: page.ledger.enrollments[0]!.id,
      months: -2,
      today: TODAY,
    });
    await assertSaves(page, back!.ledger);
    assert.equal(page.ledger.enrollments[0]!.end, "2026-12-30");
    assert.equal(signedOf(page), null);
    await page.revert(page.ledger.changes.at(-1)!.id);
    await sign(null, 1);
    await sign("2026-01-20", 2);
    assert.equal(signedOf(page), null);
  });
});

void test("a loose charge comes back to its day, and its name is the one every list reads", async () => {
  await run(async (page, { tx }) => {
    const charge = newCharge({ due: "2026-01-30" });
    const { id } = charge;
    await page.save({ ...page.ledger, charges: [...page.ledger.charges, charge] });
    const shift = async (months: number): Promise<void> =>
      assertSaves(
        page,
        editMany(page.ledger, { ids: [id], deed: { do: "months", months }, today: TODAY }).ledger,
      );
    await shift(1);
    assert.equal(page.charge(id).due, "2026-02-28");
    await shift(-1);
    assert.equal(page.charge(id).due, "2026-01-30");
    const nameOf = async (): Promise<string | null> => {
      const { order } = await tx.installment.findUniqueOrThrow({
        where: { id },
        select: { order: { select: { description: true } } },
      });
      return order.description;
    };
    for (const description of ["Camiseta", ""]) {
      const { ledger } = editCharge(page.ledger, { id, fields: { description }, today: TODAY });
      await assertSaves(page, ledger);
      assert.equal(page.charge(id).description, description);
      assert.equal(await nameOf(), description || null);
    }
  });
});
