import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { financeCreateOrderInputSchema, type LedgerCharge } from "@lazuli/validators";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

/**
 * Two rules answer "does this enrollment already have a fee?". The contract counts any order that
 * was not canceled; the sheet counts only one with an installment still charged. These tests write
 * down what each entry does with a fee that was waived whole. They do not say which rule is right.
 */
void after(() => db.$disconnect());

type FeeInput = Parameters<Scene["service"]["setContractEnrollmentFee"]>[0];
type Fee = FeeInput["fee"];
type Input = { scene: Scene; page: LedgerPage; waived: string };
const old = { amountCents: 12_500, dueDate: "2026-02-10" };
const next = { amountCents: 9_000, dueDate: "2026-03-10" };

const setFee = (
  { service, contractId }: Scene,
  { seen, fee }: { seen: Fee; fee: Fee },
): ReturnType<Scene["service"]["setContractEnrollmentFee"]> =>
  service.setContractEnrollmentFee(
    { commandId: randomUUID(), contractId, seen, fee, ...(!fee && { reason: "Taxa dispensada" }) },
    now,
  );

/** A contract whose only fee, in one installment, was waived on the sheet. */
async function waivedFee(run: (input: Input) => Promise<void>): Promise<void> {
  const term: [string, string] = ["2026-01-01", "2026-12-31"];
  await scenario({ lines: [["2026-02-10", 30_000]], term }, async (scene) => {
    await setFee(scene, { seen: null, fee: old });
    const page = await ledgerPage(scene);
    const { id } = page.ledger.charges.find(({ kind }) => kind === "ENROLLMENT_FEE")!;
    await page.change(id, { canceled: true });
    await run({ scene, page, waived: id });
  });
}

const feeOnSheet = ({ ledger: { enrollments } }: LedgerPage): LedgerCharge =>
  newCharge({
    kind: "ENROLLMENT_FEE",
    description: "",
    enrollmentId: enrollments[0]!.id,
    due: next.dueDate,
    cents: next.amountCents,
  });
const addOnSheet = async (page: LedgerPage): Promise<string> => {
  const fee = feeOnSheet(page);
  const { enrollments, charges } = page.ledger;
  await page.save({ enrollments, charges: [...charges, fee] });
  return fee.id;
};

/** The fees on record, oldest first: canceled or not, and whether each installment is waived. */
async function fees({ tx, contractId }: Scene): Promise<object[]> {
  const orders = await tx.order.findMany({
    where: { contractId, kind: "ENROLLMENT_FEE", deletedAt: {} },
    orderBy: { createdAt: "asc" },
    include: { installments: { where: { deletedAt: {} } } },
  });
  return orders.map(({ principalAmountCents, cancelledAt, deletedAt, installments }) => ({
    cents: principalAmountCents,
    canceled: cancelledAt !== null,
    deleted: deletedAt !== null,
    installments: installments.map((row) => ({
      id: row.id,
      waived: row.waivedAt !== null,
      deleted: row.deletedAt !== null,
    })),
  }));
}
const feeRow = (id: string, { cents, waived }: { cents: number; waived: boolean }): object => ({
  cents,
  canceled: false,
  deleted: false,
  installments: [{ id, waived, deleted: false }],
});

void test("by the contract, a waived fee still counts and a new charge of a fee is refused", async () => {
  await waivedFee(async ({ scene, waived }) => {
    const { tx, service, contractId } = scene;
    const before = await fees(scene);
    assert.deepEqual(before, [feeRow(waived, { cents: 12_500, waived: true })]);
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const values = financeCreateOrderInputSchema.parse({
      commandId: randomUUID(),
      kind: "ENROLLMENT_FEE",
      contractId,
      beneficiaryStudentIds: [studentId],
      principalAmountCents: next.amountCents,
      firstDueDate: next.dueDate,
    });
    await assert.rejects(service.createOrder(values), /já tem taxa de matrícula/u);
    assert.deepEqual(await fees(scene), before);
  });
});

void test("the contract's fee editor sees the waived fee and asks to remove it first", async () => {
  await waivedFee(async ({ scene, waived }) => {
    const before = await fees(scene);
    await assert.rejects(setFee(scene, { seen: null, fee: next }), /Alguém alterou a taxa/u);
    await assert.rejects(setFee(scene, { seen: old, fee: next }), /tem dispensa, ajuste/u);
    assert.deepEqual(await fees(scene), before);
    const removed = await setFee(scene, { seen: old, fee: null });
    const added = await setFee(scene, { seen: null, fee: next });
    assert.deepEqual([removed.change, added.change], ["REMOVED", "ADDED"]);
    const [first, second, ...others] = await fees(scene);
    assert.deepEqual(first, {
      ...feeRow(waived, { cents: 12_500, waived: true }),
      canceled: true,
    });
    assert.deepEqual(
      [(second as { cents: number }).cents, (second as { canceled: boolean }).canceled],
      [9_000, false],
    );
    assert.deepEqual(others, []);
  });
});

void test("by the sheet, a waived fee does not count and a second one is charged beside it", async () => {
  await waivedFee(async ({ scene, page, waived }) => {
    const added = await addOnSheet(page);
    assert.deepEqual(await fees(scene), [
      feeRow(waived, { cents: 12_500, waived: true }),
      feeRow(added, { cents: 9_000, waived: false }),
    ]);
    // A third one is refused, now that one of them is charged.
    await assert.rejects(addOnSheet(page), /já tem taxa, de R\$\s90,00/u);
  });
});

void test("with both on record, the contract's editor reaches only the waived one", async () => {
  await waivedFee(async ({ scene, page, waived }) => {
    const added = await addOnSheet(page);
    const both = await fees(scene);
    const cheaper = { ...next, amountCents: 8_000 };
    await assert.rejects(setFee(scene, { seen: next, fee: cheaper }), /Alguém alterou a taxa/u);
    await assert.rejects(setFee(scene, { seen: old, fee: cheaper }), /tem dispensa, ajuste/u);
    assert.deepEqual(await fees(scene), both);
    // Removing "the fee" takes the waived one, and only then the charged one can be changed.
    const { change, before } = await setFee(scene, { seen: old, fee: null });
    assert.deepEqual([change, before], ["REMOVED", old]);
    await setFee(scene, { seen: next, fee: cheaper });
    assert.deepEqual(await fees(scene), [
      { ...feeRow(waived, { cents: 12_500, waived: true }), canceled: true },
      feeRow(added, { cents: 8_000, waived: false }),
    ]);
  });
});
