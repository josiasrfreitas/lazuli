import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { editCharge, editMany, shiftTuition } from "@lazuli/domain/student-ledger";
import type { SignedPlanNow } from "@lazuli/validators";
import { renewalFinance, saveSignature } from "../../src/finance/index.js";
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
const signedOf = (page: LedgerPage): SignedPlanNow | undefined =>
  Object.values(page.ledger.details.contracts)[0]!.signedPlan;

const priced = (page: LedgerPage, { id, cents }: { id: string; cents: number }): Promise<void> =>
  assertSaves(page, editCharge(page.ledger, { id, fields: { cents }, today: TODAY }).ledger);

void test("a signed contract keeps what was signed and says when the plan is another", async () => {
  await run(async (page, { tx, contractId, ids, service }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    const sign = async (signedOn: string | null, version: number): Promise<void> => {
      await saveSignature(tx, { today: TODAY, contractId, signedOn, version, actorId });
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
    // Two months more, saved on the 30th: what was signed on the 20th was not kept by anyone.
    await sign("2026-01-20", 2);
    assert.equal(signedOf(page), "unknown");
    await sign(null, 3);
    assert.equal(signedOf(page), null);
    await sign("2026-01-31", 4);
    assert.equal(signedOf(page), null);
  });
});

void test("what was signed adds up as the document does, less the fixed discount", async () => {
  await run(async (page, { tx, contractId, ids }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    await tx.contract.update({ where: { id: contractId }, data: { fixedDiscountCents: 1_000 } });
    const signedOn = "2025-12-01";
    await saveSignature(tx, { today: TODAY, contractId, signedOn, version: 0, actorId });
    await page.reload();
    await assertSaves(
      page,
      editCharge(page.ledger, { id: ids[2]!, fields: { cents: 25_000 }, today: TODAY }).ledger,
    );
    assert.deepEqual(signedOf(page), { count: 3, totalCents: 87_000, endsOn: "2026-12-30" });
  });
});

void test("the same signature undone and recorded again has the plan it had", async () => {
  await run(async (page, { tx, contractId, ids }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    let version = 0;
    const sign = async (signedOn: string | null): Promise<SignedPlanNow> => {
      const saved = await saveSignature(tx, {
        today: TODAY,
        contractId,
        signedOn,
        version,
        actorId,
      });
      ({ version } = saved);
      await page.reload();
      return saved.signedPlan;
    };
    const cheaper = (cents: number): Promise<void> => priced(page, { id: ids[2]!, cents });
    await sign("2025-12-01");
    await cheaper(25_000);
    const signed = { count: 3, totalCents: 90_000, endsOn: "2026-12-30" };
    assert.deepEqual(signedOf(page), signed);
    assert.equal(await sign(null), null);
    assert.deepEqual(await sign("2025-12-01"), signed);
    // As many times as it is undone.
    await sign(null);
    assert.deepEqual(await sign("2025-12-01"), signed);
    // On another day it is another signature, and going back to the first one is one too.
    await sign(null);
    assert.equal(await sign("2025-12-02"), "unknown");
    await sign(null);
    assert.equal(await sign("2025-12-01"), "unknown");
  });
});

void test("a plan that changed after the signature was undone is not the one that was signed", async () => {
  await run(async (page, { tx, contractId, ids }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    const signedOn = "2025-12-01";
    await saveSignature(tx, { today: TODAY, contractId, signedOn, version: 0, actorId });
    await saveSignature(tx, { today: TODAY, contractId, signedOn: null, version: 1, actorId });
    await page.reload();
    await assertSaves(
      page,
      editCharge(page.ledger, { id: ids[2]!, fields: { cents: 25_000 }, today: TODAY }).ledger,
    );
    const again = await saveSignature(tx, {
      today: TODAY,
      contractId,
      signedOn,
      version: 2,
      actorId,
    });
    assert.equal(again.signedPlan, "unknown");
  });
});

void test("a signature of today is of the plan as it is now, also when it changed earlier today", async () => {
  await run(async (page, { tx, contractId, ids }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    // Changes are stamped by the database, with the real day.
    const today = saoPauloDateOnly(new Date());
    let version = 0;
    const sign = async (signedOn: string | null): Promise<SignedPlanNow> => {
      const saved = await saveSignature(tx, { today, contractId, signedOn, version, actorId });
      ({ version } = saved);
      await page.reload();
      return saved.signedPlan;
    };
    const change = (cents: number): Promise<void> => priced(page, { id: ids[2]!, cents });
    await change(25_000);
    assert.equal(await sign("2025-12-01"), "unknown");
    await sign(null);
    // Null says that what was signed is what there is.
    assert.equal(await sign(today), null);
    const signed = { count: 3, totalCents: 85_000, endsOn: "2026-12-30" };
    await change(20_000);
    assert.deepEqual(signedOf(page), signed);
    // Undone by mistake, it comes back with the plan it had, not with the one of now.
    await sign(null);
    assert.deepEqual(await sign(today), signed);
    // Changed while undone, it is another signature, of the plan as it is now.
    await sign(null);
    await change(28_000);
    assert.equal(await sign(today), null);
  });
});

void test("the signature beside the enrollment of a semester is of its own contract", async () => {
  await run(async (page, { tx, contractId }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    await saveSignature(tx, {
      today: TODAY,
      contractId,
      signedOn: "2025-12-01",
      version: 0,
      actorId,
    });
    const { studentId } = page;
    const { payerId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const read = async (): Promise<(string | null)[]> => {
      const all = await renewalFinance(tx, {
        ids: [studentId],
        today: TODAY,
        start: new Date("2026-01-10"),
        end: new Date("2026-06-30"),
      });
      const { contractId: id, signature, contractEnd } = all.get(studentId)!;
      return [id, signature.state, contractEnd];
    };
    assert.deepEqual(await read(), [contractId, "signed", "2026-12-30"]);
    // A shorter one that starts later in the semester is the enrollment the panel shows.
    const dates = { startsOn: new Date("2026-02-10"), endsOn: new Date("2026-06-10") };
    const later = await tx.contract.create({ data: { studentId, payerId, ...dates } });
    assert.deepEqual(await read(), [later.id, "unknown", "2026-12-30"]);
    await tx.contract.update({ where: { id: later.id }, data: { deletedAt: new Date() } });
    assert.deepEqual(await read(), [contractId, "signed", "2026-12-30"]);
    // An enrollment still without a contract has no signature to show, nor another one's.
    await tx.registration.create({ data: { studentId, ...dates } });
    assert.deepEqual(await read(), [null, "unknown", "2026-12-30"]);
  });
});

void test("a plan that changed on the day it was signed or later is not taken for the signed one", async () => {
  await run(async (_page, { tx, contractId, ids, edit, undo }) => {
    const { id: actorId } = await tx.user.findFirstOrThrow({ select: { id: true } });
    const today = saoPauloDateOnly(new Date());
    const changedSince = async (day: string): Promise<boolean> => {
      const [row] = await tx.$queryRaw<{ changed: boolean }[]>`
        select contract_changed_since(${contractId}::uuid, ${day}::date) as changed`;
      return row!.changed;
    };
    assert.equal(await changedSince("2025-12-01"), false);
    const made = await edit({ type: "MOVE", installmentId: ids[2]!, dueDate: "2026-04-20" });
    assert.equal(await changedSince("2025-12-01"), true);
    assert.equal(await changedSince(today), true);
    assert.equal(await changedSince("2099-01-01"), false);
    await undo(made);
    assert.equal(await changedSince("2025-12-01"), false);
    const agree = async (newDueDate: string | null): Promise<void> => {
      await tx.installmentAgreement.create({
        data: {
          commandId: randomUUID(),
          commandFingerprint: "test",
          installmentId: ids[0]!,
          effectiveDate: new Date("2026-01-30"),
          previousDueDate: new Date("2026-02-10"),
          newDueDate: newDueDate && new Date(newDueDate),
          previousChargesCents: 0,
          reductionCents: 0,
          previousBalanceCents: 30_000,
          reason: "Prazo",
          actorId,
          actorName: "Teste",
        },
      });
    };
    await agree(null);
    assert.equal(await changedSince("2025-12-01"), false);
    await agree("2026-02-20");
    assert.equal(await changedSince("2025-12-01"), true);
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

void test("a loose charge that changes kind and name reads the same in every list, undone or not", async () => {
  await run(async (page, { tx }) => {
    const charge = { ...newCharge({ due: "2026-01-30" }), description: "Camiseta" };
    const { id } = charge;
    await page.save({ ...page.ledger, charges: [...page.ledger.charges, charge] });
    const told = async (): Promise<(string | null)[]> => {
      const { order } = await tx.installment.findUniqueOrThrow({
        where: { id },
        select: { order: { select: { description: true, kind: true } } },
      });
      const { kind, description } = page.charge(id);
      assert.deepEqual([order.kind, order.description], [kind, description || null]);
      return [kind, description];
    };
    const steps = [
      { kind: "ENROLLMENT_FEE", description: "Taxa corrigida" },
      { kind: "ENROLLMENT_FEE", description: "Taxa" },
      { kind: "OTHER", description: "Camiseta nova" },
      { kind: "ENROLLMENT_FEE", description: "" },
    ] as const;
    const seen = [await told()];
    for (const fields of steps) {
      await assertSaves(page, editCharge(page.ledger, { id, fields, today: TODAY }).ledger);
      const after = await told();
      seen.push(after);
      const { id: changeId } = page.ledger.changes.at(-1)!;
      await page.revert(changeId);
      assert.deepEqual(await told(), seen.at(-2));
      await page.revert(changeId);
      assert.deepEqual(await told(), after);
    }
    assert.deepEqual(seen.at(-1), ["ENROLLMENT_FEE", ""]);
  });
});
