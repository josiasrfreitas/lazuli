import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { ledgerPage, newCharge } from "../support/ledger-scenario.js";
import { now, reason, scenario, type Scene } from "../support/restructure-scenario.js";
import { TEST_MATERIAL_SETTINGS } from "../support/contract-material-fixture.js";

void after(() => db.$disconnect());

type Operations = ContractRestructurePreview["operations"];
type Preview = Awaited<ReturnType<Scene["preview"]>>;
type Granted = {
  scene: Scene;
  contractId: string;
  studentId: string;
  preview: (operations: Operations) => Promise<Preview>;
  confirm: (operations: Operations, version?: string) => Promise<void>;
  /** The contract as the enrollment list and its own page read it. */
  read: () => Promise<{ scholarshipPct: number; monthlyAmountCents: number }>;
};
const terms = (patch: Extract<Operations[number], { type: "SET_TERMS" }>["terms"]): Operations => [
  { type: "SET_TERMS", scope: "UPCOMING", terms: patch },
];

/** A contract created by the school with a full scholarship: a price, and no tuition charge. */
async function granted(work: (input: Granted) => Promise<void>): Promise<void> {
  await scenario({ lines: [["2026-02-10", 30_000]] }, async (scene) => {
    const { tx, service, payerId } = scene;
    const settings = {
      ...TEST_MATERIAL_SETTINGS,
      tuitionCeilingCents: 30_000,
      maximumDiscountPct: 20,
      punctualityDiscountPct: 0,
      interestRatePctMonthly: 0,
      cancellationFeePct: 10,
      materialPriceCents: 0,
    };
    await tx.financeSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", ...settings },
      update: settings,
    });
    const { id: studentId } = await tx.student.create({
      data: { fullName: "Bolsista", status: "ACTIVE" },
    });
    const { id: contractId } = await service.createMonthlyContract({
      commandId: randomUUID(),
      payerId,
      studentId,
      agreedOn: "2026-01-15",
      startsOn: "2026-01-15",
      durationMonths: 6,
      firstDueDate: "2026-02-10",
      monthlyAmountCents: 30_000,
      punctualityDiscountPct: 0,
      scholarshipPct: 100,
      scholarshipAgreement: "Convênio",
    });
    assert.equal(await tx.order.count({ where: { contractId, kind: "TUITION" } }), 0);
    const user = await tx.user.findFirstOrThrow({ where: { name: "Remanejamento" } });
    const actor = { staffUserId: user.id, actorName: user.name, now };
    const preview: Granted["preview"] = (operations) =>
      service.previewContractRestructure({ ...actor, values: { contractId, operations } });
    await work({
      scene,
      contractId,
      studentId,
      preview,
      confirm: async (operations, seen) => {
        const { version } = seen === undefined ? await preview(operations) : { version: seen };
        await service.confirmContractRestructure({
          ...actor,
          values: {
            contractId,
            operations,
            version,
            commandId: randomUUID(),
            reason,
          },
        });
      },
      read: async () => {
        const { rows } = await service.listEnrollments({ page: 1, now, studentId });
        const listed = rows.find((row) => row.contractId === contractId);
        assert.ok(listed);
        const { scholarshipPct, monthlyAmountCents } = await service.readContract(contractId, now);
        assert.equal(listed.scholarshipPct, scholarshipPct);
        return { scholarshipPct, monthlyAmountCents };
      },
    });
  });
}

void test("a full scholarship is not taken off while no tuition was posted, and the contract stays readable", async () => {
  await granted(async ({ scene: { tx }, contractId, preview, confirm, read }) => {
    const free = { scholarshipPct: 100, monthlyAmountCents: 0 };
    assert.deepEqual(await read(), free);
    const { version } = await preview(terms({ fixedLateFeeCents: 500 }));
    for (const scholarshipPct of [0, 50]) {
      const without = terms({ scholarshipPct });
      await assert.rejects(preview(without), {
        code: "BAD_REQUEST",
        message: /ainda não tem mensalidade lançada.*Lançar cobrança/u,
      });
      // The same plan answers the confirmation, whatever was previewed before it.
      await assert.rejects(confirm(without, version), /ainda não tem mensalidade lançada/);
    }
    assert.deepEqual(await read(), free);
    assert.equal(await tx.contractRestructure.count({ where: { contractId } }), 0);
    assert.equal(await tx.order.count({ where: { contractId } }), 0);
  });
});

void test("terms that keep the full scholarship are still changed without any tuition", async () => {
  await granted(async ({ confirm, read }) => {
    await confirm(
      terms({ scholarshipAgreement: "Convênio renovado", baseMonthlyAmountCents: 28_000 }),
    );
    assert.deepEqual(await read(), { scholarshipPct: 100, monthlyAmountCents: 0 });
  });
});

void test("with the tuition posted first, the full scholarship is taken off", async () => {
  await granted(async ({ scene, studentId, confirm, read }) => {
    const page = await ledgerPage(scene, studentId);
    const { enrollments, charges } = page.ledger;
    const tuition = ["2026-02-10", "2026-03-10"].map((due) =>
      newCharge({
        kind: "TUITION",
        description: "",
        enrollmentId: enrollments[0]!.id,
        due,
        cents: 30_000,
      }),
    );
    await page.save({ enrollments, charges: [...charges, ...tuition] });
    await confirm(terms({ scholarshipPct: 0 }));
    assert.deepEqual(await read(), { scholarshipPct: 0, monthlyAmountCents: 30_000 });
    const { charges: posted, changes } = await page.reload();
    assert.deepEqual(
      posted.map(({ due, cents }) => [due, cents]),
      [
        ["2026-02-10", 30_000],
        ["2026-03-10", 30_000],
      ],
    );
    // Undoing what was posted leaves nothing to receive, and the contract is still read.
    await page.revert(changes.at(-1)!.id);
    assert.deepEqual(page.ledger.charges, []);
    assert.deepEqual(await read(), { scholarshipPct: 0, monthlyAmountCents: 30_000 });
  });
});
