import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import {
  giveBack,
  now,
  owed,
  reason,
  receive,
  scenario,
  type Scene,
} from "../support/restructure-scenario.js";

const term: [string, string] = ["2026-01-01", "2026-12-31"];
const pair: [string, number][] = [
  ["2026-03-10", 50_000],
  ["2026-04-10", 30_000],
];
void after(() => db.$disconnect());

void test("one installment changes from the table with a reason written by the server", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const [first, second] = scene.ids as [string, string];
    await scene.edit({ type: "MOVE", installmentId: first, dueDate: "2026-05-20" });
    await scene.edit({ type: "MOVE", installmentId: first, amountCents: 45_000 });
    await scene.edit({ type: "REMOVE", installmentId: second });
    const history = await scene.service.contractRestructureHistory(scene.contractId);
    assert.ok(history.every((row) => row.changes === row.reason));
    assert.deepEqual(history.map((row) => row.reason).toSorted(), [
      "Parcela 1 removida: 10/04/2026, R$ 300,00",
      "Parcela 1: vencimento de 10/03/2026 para 20/05/2026",
      "Parcela 2: valor de R$ 500,00 para R$ 450,00",
    ]);
    assert.deepEqual(await scene.schedule(), [[1, "2026-05-20", 45_000]]);
  });
});

void test("larger changes still need a typed reason", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const operations = scene.ids.map((installmentId) => ({
      type: "REMOVE" as const,
      installmentId,
    }));
    const { version } = await scene.preview(operations);
    await assert.rejects(
      scene.service.confirmContractRestructure({
        actorName: "Remanejamento",
        now,
        values: { contractId: scene.contractId, operations, version, commandId: randomUUID() },
      }),
      /Informe o motivo/,
    );
  });
});

void test("undoing a removal, an addition and a change restores rows, order and due day", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const { contractId, orderId } = scene;
    const [first, second] = scene.ids as [string, string];
    await scene.confirm([
      { type: "REMOVE", installmentId: first },
      { type: "MOVE", installmentId: second, dueDate: "2026-02-25", amountCents: 45_000 },
      { type: "ADD", orderId, dueDate: "2026-05-25", amountCents: 10_000 },
    ]);
    const [entry] = await scene.service.contractRestructureHistory(contractId);
    assert.equal(entry!.undoBlockedBy, null);
    const undoId = await scene.undo(entry!.id);
    assert.deepEqual(await scene.schedule(), [
      [1, "2026-03-10", 50_000],
      [2, "2026-04-10", 30_000],
    ]);
    const rows = await scene.tx.installment.findMany({
      where: { orderId },
      orderBy: { dueDate: "asc" },
    });
    assert.deepEqual(
      rows.map((row) => row.id),
      [first, second],
    );
    const order = await scene.tx.order.findUniqueOrThrow({ where: { id: orderId } });
    assert.deepEqual(
      [order.principalAmountCents, order.installmentCount, order.dueDay],
      [80_000, 2, 10],
    );
    const history = await scene.service.contractRestructureHistory(contractId);
    const original = history.find((row) => row.id === entry!.id)!;
    const undo = history.find((row) => row.id === undoId)!;
    assert.deepEqual([original.reason, original.undone], [reason, true]);
    assert.deepEqual([undo.kind, undo.undoes], ["UNDO", entry!.id]);
    assert.equal(undo.reason, `Desfeita a alteração de 30/01/2026 (${reason})`);
    await assert.rejects(scene.undo(entry!.id), /já foi desfeita/);
    await assert.rejects(scene.undo(undoId), /já é um desfazer/);
  });
});

void test("undoing a move with interest returns to the old due date and its running interest", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      const moved = await scene.edit({
        type: "MOVE",
        installmentId: id,
        dueDate: "2026-03-01",
        amountCents: 40_000,
      });
      assert.deepEqual(await owed(scene, { id, on: "2026-03-01" }), {
        principal: 40_000,
        charges: 0,
      });
      await scene.undo(moved);
      // As if it had never moved: R$ 500,00 for 60 days at 2% a month is R$ 20,00.
      assert.deepEqual(await owed(scene, { id, on: "2026-03-01" }), {
        principal: 50_000,
        charges: 2_000,
      });
      assert.deepEqual(await scene.schedule(), [[1, "2025-12-31", 50_000]]);
    },
  );
});

void test("a payment of R$ 450 blocks the undo until it is really reversed", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const { tx, contractId } = scene;
    const [first] = scene.ids as [string, string];
    await tx.contract.update({ where: { id: contractId }, data: { punctualityDiscountPct: 10 } });
    const moved = await scene.edit({ type: "MOVE", installmentId: first, dueDate: "2026-03-20" });
    const payment = await receive(scene, { id: first, date: "2026-01-30" });
    assert.equal(payment.amountCents, 45_000);
    await assert.rejects(scene.undo(moved), /Parcela 1 recebeu pagamento.*Cancele o recebimento/);
    await giveBack(scene, payment);
    await scene.undo(moved);
    const row = await tx.installment.findUniqueOrThrow({ where: { id: first } });
    assert.deepEqual([row.dueDate, row.amountCents], [new Date("2026-03-10"), 50_000]);
    assert.deepEqual(await owed(scene, { id: first, on: "2026-01-30" }), {
      principal: 50_000,
      charges: 0,
    });
    // Restored, it can be paid again with the same R$ 50,00 off, and nothing is left.
    const again = await receive(scene, { id: first, date: "2026-01-30" });
    assert.equal(again.amountCents, 45_000);
    assert.deepEqual(await owed(scene, { id: first, on: "2026-01-30" }), {
      principal: 0,
      charges: 0,
    });
  });
});

void test("a discount granted outside any payment still blocks the undo", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const [first] = scene.ids as [string, string];
    const moved = await scene.edit({ type: "MOVE", installmentId: first, dueDate: "2026-03-20" });
    await giveBack(scene, await receive(scene, { id: first, date: "2026-01-30", cents: 1_000 }));
    await scene.tx.installmentAdjustment.create({
      data: {
        installmentId: first,
        type: "DISCOUNT",
        amountCents: -2_000,
        reason: "Bolsa",
        effectiveDate: new Date("2026-01-30"),
      },
    });
    await assert.rejects(scene.undo(moved), /encargo, desconto ou redução lançado depois/);
  });
});

void test("interest left by a returned payment follows the restored due date", async () => {
  await scenario(
    { lines: [["2026-01-15", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      const moved = await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2025-12-31" });
      // Thirty days late posts R$ 10,00; the restored date is only fifteen days late.
      await giveBack(scene, await receive(scene, { id, date: "2026-01-30", cents: 20_000 }));
      await scene.undo(moved);
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 50_000,
        charges: 500,
      });
    },
  );
});

void test("undoing a move leaves only the interest a standing payment had posted", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      await receive(scene, { id, date: "2026-01-05", cents: 20_000 });
      const posted = { where: { installmentId: id, deletedAt: null }, select: { id: true } };
      const original = await scene.tx.installmentAdjustment.findMany(posted);
      const moved = await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2026-03-01" });
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 30_000,
        charges: 0,
      });
      await scene.undo(moved);
      assert.deepEqual(await scene.tx.installmentAdjustment.findMany(posted), original);
    },
  );
});

void test("changes to the same installment are undone newest first; unrelated ones do not wait", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const [first, second] = scene.ids as [string, string];
    const older = await scene.edit({ type: "MOVE", installmentId: first, dueDate: "2026-03-20" });
    const unrelated = await scene.edit({ type: "REMOVE", installmentId: second });
    const newer = await scene.edit({ type: "MOVE", installmentId: first, amountCents: 1_000 });
    await assert.rejects(
      scene.undo(older),
      /Desfaça primeiro a alteração de 30\/01\/2026 \(Parcela 1: valor de R\$ 500,00 para R\$ 10,00\)/,
    );
    await scene.undo(newer);
    await scene.undo(older);
    assert.deepEqual(await scene.schedule(), [[1, "2026-03-10", 50_000]]);
    await scene.undo(unrelated);
    assert.deepEqual(await scene.schedule(), [
      [1, "2026-03-10", 50_000],
      [2, "2026-04-10", 30_000],
    ]);
  });
});

void test("undoes terms and an extension, but not after the contract changed or was renewed", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const { tx, contractId, service } = scene;
    const initial = await service.contractTerms(contractId);
    await scene.confirm(
      [
        {
          type: "SET_TERMS",
          scope: "UPCOMING",
          terms: { fixedLateFeeCents: 500, interestRatePctMonthly: 1.5 },
        },
      ],
      "2027-03-31",
    );
    const [entry] = await service.contractRestructureHistory(contractId);
    await tx.contract.update({ where: { id: contractId }, data: { fixedLateFeeCents: 700 } });
    await assert.rejects(scene.undo(entry!.id), /condições do contrato mudaram depois/);
    await tx.contract.update({ where: { id: contractId }, data: { fixedLateFeeCents: 500 } });
    const { studentId, payerId } = await tx.contract.findUniqueOrThrow({
      where: { id: contractId },
    });
    const renewal = await tx.contract.create({
      data: { studentId, payerId, renewedFromId: contractId, startsOn: new Date("2027-04-01") },
    });
    await assert.rejects(scene.undo(entry!.id), /já foi renovado.*Cancele a renovação/);
    await tx.contract.update({ where: { id: renewal.id }, data: { deletedAt: now } });
    await scene.undo(entry!.id);
    assert.deepEqual(await service.contractTerms(contractId), initial);
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    assert.deepEqual([contract.endsOn, contract.durationMonths], [new Date("2026-12-31"), 12]);
  });
});

void test("refuses to undo a record saved before undo existed", async () => {
  await scenario({ lines: pair, term }, async (scene) => {
    const id = await scene.edit({
      type: "MOVE",
      installmentId: scene.ids[0]!,
      dueDate: "2026-03-20",
    });
    await scene.tx.contractRestructure.update({ where: { id }, data: { snapshot: {} } });
    await assert.rejects(scene.undo(id), /anterior à opção de desfazer/);
  });
});

void test("restructured, undone and paid late: R$ 500 plus R$ 10 of interest, to the cent", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const id = scene.ids[0]!;
      const moved = await scene.edit({
        type: "MOVE",
        installmentId: id,
        dueDate: "2026-03-01",
        amountCents: 40_000,
      });
      await scene.undo(moved);
      // R$ 200,00 on 05/01 covers R$ 1,67 of interest first; 25 days over R$ 301,67 add R$ 5,02.
      await receive(scene, { id, date: "2026-01-05", cents: 20_000 });
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), {
        principal: 30_167,
        charges: 502,
      });
      const last = await receive(scene, { id, date: "2026-01-30" });
      assert.equal(last.amountCents, 30_669);
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), { principal: 0, charges: 0 });
    },
  );
});

void test("an agreement made by a restructure is undone with it and stays in the history", async () => {
  await scenario(
    { lines: [["2025-12-31", 50_000]], interestPct: 2, term: ["2025-12-01", "2026-12-31"] },
    async (scene) => {
      const { tx, service } = scene;
      const id = scene.ids[0]!;
      const moved = await scene.edit({ type: "MOVE", installmentId: id, dueDate: "2026-03-01" });
      const record = await tx.contractRestructure.findUniqueOrThrow({ where: { id: moved } });
      const agreement = await tx.installmentAgreement.create({
        data: {
          installmentId: id,
          commandId: record.commandId,
          commandFingerprint: record.fingerprint,
          effectiveDate: new Date("2026-01-30"),
          previousDueDate: new Date("2025-12-31"),
          newDueDate: new Date("2026-03-01"),
          previousChargesCents: 1_000,
          reductionCents: 0,
          previousBalanceCents: 51_000,
          reason,
          actorId: record.actorId,
          actorName: record.actorName,
        },
      });
      // Moves no longer make agreements, so the record is given the one it would have listed.
      const snapshot = structuredClone(record.snapshot) as {
        undo: { installments: { after: { agreementIds: string[] } }[] };
      };
      snapshot.undo.installments[0]!.after.agreementIds = [agreement.id];
      await tx.contractRestructure.update({ where: { id: moved }, data: { snapshot } });
      await assert.rejects(
        service.undoTreatment(
          { agreementId: agreement.id, reason },
          { actorName: record.actorName, now },
        ),
        /faz parte de um remanejamento/,
      );
      await scene.undo(moved);
      const kept = await tx.installmentAgreement.findUniqueOrThrow({ where: { id: agreement.id } });
      assert.deepEqual(
        [kept.deletedAt, kept.undoneById, kept.undoneByName, kept.undoReason?.slice(0, 32)],
        [now, record.actorId, "Remanejamento", "Desfeita a alteração de 30/01/20"],
      );
      const paid = await receive(scene, { id, date: "2026-01-30" });
      assert.equal(paid.amountCents, 51_000);
      assert.deepEqual(await owed(scene, { id, on: "2026-01-30" }), { principal: 0, charges: 0 });
    },
  );
});

void test("a full scholarship and the installments it cancels are saved and undone together", async () => {
  const lines: [string, number][] = [
    ["2026-01-10", 20_000],
    ["2026-02-10", 20_000],
    ["2026-03-10", 20_000],
    ["2026-04-10", 17_500],
  ];
  await scenario({ lines }, async (scene) => {
    const { tx, contractId, ids } = scene;
    await tx.contract.update({
      where: { id: contractId },
      data: {
        baseMonthlyAmountCents: 40_000,
        monthlyAmountCents: 20_000,
        scholarshipPct: 50,
        scholarshipAgreement: "Convênio",
      },
    });
    const terms = {
      type: "SET_TERMS" as const,
      scope: "UPCOMING" as const,
      terms: { scholarshipPct: 100, scholarshipAgreement: "Convênio integral" },
    };
    const agreed = async (): Promise<(number | null)[]> => {
      const row = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      return [Number(row.scholarshipPct), row.monthlyAmountCents];
    };
    const latest = async (): Promise<string> => {
      const rows = await tx.contractRestructure.findMany({
        where: { contractId },
        orderBy: { createdAt: "desc" },
      });
      return rows[0]!.id;
    };
    const before = await scene.schedule();
    const removed = ids
      .slice(1, 3)
      .map((installmentId) => ({ type: "REMOVE" as const, installmentId }));
    await scene.confirm([...removed, terms]);
    assert.deepEqual(await scene.schedule(), [
      [1, "2026-01-10", 20_000],
      [2, "2026-04-10", 17_500],
    ]);
    assert.deepEqual(await agreed(), [100, 0]);
    await scene.undo(await latest());
    assert.deepEqual(await scene.schedule(), before);
    assert.deepEqual(await agreed(), [50, 20_000]);

    // Unchecked in the review: the scholarship alone, and everything stays to be paid.
    await scene.confirm([terms]);
    assert.deepEqual(await scene.schedule(), before);
    assert.deepEqual(await agreed(), [100, 0]);
  });
});

/** Installments of R$ 300,00 with each of the states a scholarship may find. */
const states = [
  ["2026-01-10", 30_000],
  ["2026-02-10", 30_000],
  ["2026-03-10", 30_000],
  ["2026-04-10", 30_000],
  ["2026-05-10", 30_000],
  ["2026-06-10", 30_000],
] as [string, number][];

async function assertHalved(
  { tx }: Scene,
  { ids, fixed }: { ids: string[]; fixed: number },
): Promise<void> {
  for (const id of ids) {
    const row = await tx.installment.findUniqueOrThrow({
      where: { id },
      select: {
        amountCents: true,
        adjustments: { where: { deletedAt: null }, select: { amountCents: true } },
      },
    });
    assert.deepEqual(row, {
      amountCents: 15_000,
      adjustments: fixed ? [{ amountCents: -fixed }] : [],
    });
  }
}

for (const fixed of [0, 1_000])
  for (const punctuality of [0, 10])
    for (const pct of [50, 100])
      for (const applied of [true, false])
        void test(`scholarship of ${pct}%, fixed discount ${fixed}, on time ${punctuality}%, ${applied ? "applied" : "terms only"}: saved to the cent and undone`, async () => {
          await scenario({ lines: states, term, discountPct: punctuality }, async (scene) => {
            const { tx, contractId, ids, service } = scene;
            const [, partial, negotiated, own, ...following] = ids as [
              string,
              string,
              string,
              string,
              string,
              string,
            ];
            await tx.contract.update({
              where: { id: contractId },
              data: {
                baseMonthlyAmountCents: 30_000,
                monthlyAmountCents: 30_000,
                punctualityDiscountPct: punctuality,
                standardPunctualityDiscountPct: punctuality,
                fixedDiscountCents: fixed,
              },
            });
            const discounts = ids.map((installmentId) => ({
              installmentId,
              cents: fixed + (installmentId === own ? 500 : 0),
            }));
            await tx.installmentAdjustment.createMany({
              data: discounts
                .filter(({ cents }) => cents > 0)
                .map(({ installmentId, cents }) => ({
                  installmentId,
                  type: "DISCOUNT" as const,
                  role: "FIXED_DISCOUNT" as const,
                  amountCents: -cents,
                })),
            });
            await receive(scene, { id: partial, date: "2026-01-30", cents: 5_000 });
            const actor = await tx.user.findFirstOrThrow({
              where: { name: "Remanejamento" },
              orderBy: { createdAt: "desc" },
            });
            await tx.installmentAgreement.create({
              data: {
                installmentId: negotiated,
                commandId: randomUUID(),
                commandFingerprint: "negotiated",
                effectiveDate: new Date("2026-01-30"),
                previousDueDate: new Date("2026-03-10"),
                newDueDate: new Date("2026-03-10"),
                previousChargesCents: 0,
                reductionCents: 0,
                previousBalanceCents: 30_000 - fixed,
                reason,
                actorId: actor.id,
                actorName: actor.name,
              },
            });
            type Read = Awaited<ReturnType<typeof service.contractRestructureSchedule>>;
            const read = (): Promise<Read> => service.contractRestructureSchedule(contractId, now);
            const before = await read();
            const open = ({ rows }: Read, id: string): number | undefined =>
              rows.find((row) => row.installmentId === id)?.openPrincipalCents;
            // The base the review compares with: the monthly amount less the fixed discount.
            assert.equal(before.fixedDiscountCents, fixed);
            for (const id of following) assert.equal(open(before, id), 30_000 - fixed);
            assert.equal(open(before, own), 30_000 - fixed - 500);

            const net = 15_000 - fixed;
            await scene.confirm([
              ...(applied
                ? following.map((installmentId) =>
                    pct === 100
                      ? { type: "REMOVE" as const, installmentId }
                      : { type: "MOVE" as const, installmentId, amountCents: net },
                  )
                : []),
              {
                type: "SET_TERMS",
                scope: "UPCOMING",
                terms: { scholarshipPct: pct, scholarshipAgreement: "Convênio" },
              },
            ]);
            const after = await read();
            const reached: string[] = applied ? [...following] : [];
            for (const { installmentId } of before.rows) {
              if (reached.includes(installmentId))
                assert.equal(open(after, installmentId), pct === 100 ? undefined : net);
              else assert.equal(open(after, installmentId), open(before, installmentId));
            }
            // Half of the tuition with the fixed discount still apart, taken off only once.
            if (applied && pct === 50) await assertHalved(scene, { ids: following, fixed });
            const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
            assert.deepEqual(
              [contract.monthlyAmountCents, contract.fixedDiscountCents],
              [pct === 100 ? 0 : 15_000, fixed],
            );

            const [saved] = await service.contractRestructureHistory(contractId);
            assert.equal(saved!.undoBlockedBy, null);
            await scene.undo(saved!.id);
            assert.deepEqual(await read(), before);
            const restored = await service.contractTerms(contractId);
            assert.deepEqual([restored.scholarshipPct, restored.monthlyAmountCents], [0, 30_000]);
          });
        });
