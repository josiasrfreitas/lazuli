import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import { contractMaterialFixture } from "../support/contract-material-fixture.js";
import { receive, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

/** R$ 140,00 in two installments: R$ 50,00 and R$ 90,00 plus R$ 10,00 of the 10% card rate. */
async function book(scene: Scene): Promise<{ orderId: string; ids: [string, string] }> {
  const { tx, contractId } = scene;
  const { stageIds } = await contractMaterialFixture(tx, "Restructure book ");
  const orderId = randomUUID();
  const ids: [string, string] = [randomUUID(), randomUUID()];
  const line = { plannedExternalInstallments: 1 };
  await tx.order.create({
    data: {
      id: orderId,
      contractId,
      kind: "MATERIAL",
      principalAmountCents: 14_000,
      startDate: new Date("2026-02-10"),
      firstDueDate: new Date("2026-02-10"),
      dueDay: 10,
      installmentCount: 2,
      material: {
        create: {
          stageId: stageIds[0]!,
          name: "Livro 1",
          stageCode: "T1",
          category: "ADULT",
          payment: "CASH",
          listPriceCents: 14_000,
          cashDiscountPct: 0,
          chargedAmountCents: 15_000,
          cardFeePct: 0,
          cardFeeCents: 1_000,
          quotedInstallments: 1,
          quotedInstallmentCents: 15_000,
        },
      },
      installments: {
        create: [
          {
            ...line,
            id: ids[0],
            sequenceNumber: 1,
            dueDate: new Date("2026-02-10"),
            amountCents: 5_000,
            plannedCardFeePct: 0,
            plannedCardFeeCents: 0,
          },
          {
            ...line,
            id: ids[1],
            sequenceNumber: 2,
            dueDate: new Date("2026-03-10"),
            amountCents: 9_000,
            plannedCardFeePct: 10,
            plannedCardFeeCents: 1_000,
          },
        ],
      },
    },
  });
  return { orderId, ids };
}

/** Principal, charged total and fee of the sale; then date, number, amount and fee per line. */
async function stored({ tx }: Scene, orderId: string): Promise<(string | number | null)[][]> {
  const row = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { material: true, installments: { orderBy: { sequenceNumber: "asc" } } },
  });
  return [
    [row.principalAmountCents, row.material!.chargedAmountCents, row.material!.cardFeeCents],
    ...row.installments.map((line) => [
      line.id,
      line.dueDate.toISOString().slice(0, 10),
      line.amountCents,
      line.plannedCardFeeCents,
    ]),
  ];
}
const contract = {
  lines: [["2026-05-10", 50_000]] as [string, number][],
  term: ["2026-01-01", "2026-12-31"] as [string, string],
};

void test("a book installment changes date and amount, its sale follows, and it is undone", async () => {
  await scenario(contract, async (scene) => {
    const { orderId, ids } = await book(scene);
    const before = await stored(scene, orderId);
    const operation = {
      type: "MOVE",
      installmentId: ids[1],
      dueDate: "2026-02-05",
      amountCents: 4_500,
    } as const;
    const { orders } = await scene.preview([operation]);
    const [order] = orders;
    assert.deepEqual(
      [order!.kind, order!.materialName, order!.beforeCents, order!.afterCents],
      ["MATERIAL", "Livro 1", 14_000, 9_500],
    );
    const moved = await scene.edit(operation);
    // R$ 45,00 at 10% costs R$ 50,00 on the card.
    assert.deepEqual(await stored(scene, orderId), [
      [9_500, 10_000, 500],
      [ids[1], "2026-02-05", 4_500, 500],
      [ids[0], "2026-02-10", 5_000, 0],
    ]);
    const [entry] = await scene.service.contractRestructureHistory(scene.contractId);
    assert.equal(
      entry!.reason,
      "Livro 1, parcela 2: vencimento de 10/03/2026 para 05/02/2026 e valor de R$ 90,00 para R$ 45,00",
    );
    assert.deepEqual(await scene.schedule(), [[1, "2026-05-10", 50_000]]);
    await scene.undo(moved);
    assert.deepEqual(await stored(scene, orderId), before);
  });
});

void test("a book already paid changes only its date and warns with the book's name", async () => {
  await scenario(contract, async (scene) => {
    const { ids } = await book(scene);
    const installmentId = ids[0];
    await receive(scene, { id: installmentId, date: "2026-01-30", cents: 2_000 });
    await assert.rejects(
      scene.preview([{ type: "MOVE", installmentId, amountCents: 1_000 }]),
      /só pode mudar de data/,
    );
    const { warnings } = await scene.confirm([
      { type: "MOVE", installmentId, dueDate: "2027-01-10" },
    ]);
    assert.deepEqual(warnings, [
      {
        code: "OUTSIDE_TERM",
        materialName: "Livro 1",
        sequenceNumber: 2,
        dueDate: "2027-01-10",
      },
      {
        code: "HAS_PAYMENTS",
        materialName: "Livro 1",
        sequenceNumber: 2,
        dueDate: "2027-01-10",
      },
    ]);
  });
});

void test("a book cannot be cancelled and changed at once, nor removed as tuition", async () => {
  await scenario(contract, async (scene) => {
    const { orderId, ids } = await book(scene);
    const installmentId = ids[0];
    await assert.rejects(
      scene.preview([
        { type: "CANCEL_MATERIAL", orderId },
        { type: "MOVE", installmentId, dueDate: "2026-04-10" },
      ]),
      /não os dois de uma vez/,
    );
    await assert.rejects(
      scene.preview([{ type: "REMOVE", installmentId }]),
      /Selecione mensalidades/,
    );
  });
});
