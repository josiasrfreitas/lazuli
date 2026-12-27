import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import type { LedgerCharge, StudentLedger } from "@lazuli/validators";
import {
  acquired,
  assertAdds,
  catalogBook,
  contract,
  lastChange,
  PERSON,
  plus,
  student,
  three,
  type Extra,
  type Facts,
} from "../support/ledger-sales.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const first = (page: LedgerPage): string => page.ledger.enrollments[0]!.id;
const sold = (stageId: string, rows: LedgerCharge[]): Extra => ({
  books: [{ stageId, chargeIds: rows.map(({ id }) => id) }],
});
const bookRow = (change: Partial<LedgerCharge>): LedgerCharge =>
  newCharge({ kind: "MATERIAL", description: "Essentials 1", ...change });
const edited = (page: LedgerPage, rows: LedgerCharge[]): Facts => ({
  enrollments: page.ledger.enrollments,
  charges: page.ledger.charges.map((row) => rows.find(({ id }) => id === row.id) ?? row),
});
const canceled = (page: LedgerPage, ids: string[], change: Partial<LedgerCharge> = {}): Facts =>
  edited(
    page,
    ids.map((id) => ({ ...page.charge(id), canceled: true, ...change })),
  );
const people = (scene: Scene): Promise<number> =>
  scene.tx.payer.count({ where: { documentNumber: PERSON.documentNumber } });

void test("the contract prints the real installments of a book", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene);
    const rows = [3333, 3333, 3335].map((cents, index) =>
      bookRow({ cents, due: `2026-0${index + 2}-10`, enrollmentId: first(page) }),
    );
    await assertAdds(page, { ...plus(page.ledger, ...rows), extra: sold(stageId, rows) });
    const summary = await scene.service.studentSummary({ studentId: page.studentId, now });
    const terms = summary.contracts[0]?.draftTerms;
    assert.deepEqual(terms?.materialInstallmentsCents, [3333, 3333, 3335]);
  });
});

void test("calling a sale off takes the book back, and forgiving the debt does not", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const stageId = await catalogBook(scene);
    const rows = three({ kind: "MATERIAL", description: "Essentials 1" });
    const ids = rows.map(({ id }) => id);
    await page.save(plus(page.ledger, ...rows), {
      ...sold(stageId, rows),
      payerId: scene.payerId,
    });
    const has = (): Promise<string[]> => acquired(scene, page.studentId);
    // One installment less is still the same sale.
    await assertAdds(page, canceled(page, ids.slice(0, 1)));
    assert.deepEqual(await has(), []);
    await assertAdds(page, canceled(page, ids.slice(1)));
    assert.deepEqual(await has(), []);
    const { cancelledAt } = await scene.tx.order.findFirstOrThrow({
      where: { material: { stageId } },
    });
    assert.ok(cancelledAt);
    await page.revert(lastChange(page.ledger));
    assert.equal(page.charge(ids[0]!).canceled, true);
    assert.equal(page.charge(ids[1]!).canceled, false);
    await page.save(edited(page, [{ ...page.charge(ids[0]!), canceled: false }]));
    await assertAdds(page, canceled(page, ids, { bookKept: true }));
    assert.deepEqual(await has(), [stageId]);
    // Changing one's mind about the book is a change like any other.
    await assertAdds(
      page,
      edited(
        page,
        ids.map((id) => ({ ...page.charge(id), bookKept: undefined })),
      ),
    );
    assert.deepEqual(await has(), []);
  });
});

void test("what was already paid keeps the book when the rest is canceled", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene);
    const rows = three({
      kind: "MATERIAL",
      description: "Essentials 1",
      enrollmentId: first(page),
    });
    await page.save(plus(page.ledger, ...rows), sold(stageId, rows));
    await page.receive({ id: rows[0]!.id, on: "2026-01-30", cents: 9000 });
    await assertAdds(
      page,
      canceled(
        page,
        rows.slice(1).map(({ id }) => id),
      ),
    );
    assert.deepEqual(await acquired(scene, page.studentId), [stageId]);
  });
});

const payerOfCharge = async (scene: Scene, id: string): Promise<string | undefined> => {
  const { order } = await scene.tx.installment.findUniqueOrThrow({
    where: { id },
    select: { order: { select: { payer: { select: { name: true } } } } },
  });
  return order.payer?.name;
};

void test("a charge is of who was typed, and the contract keeps its own payer", async () => {
  await scenario(contract, async (scene) => {
    const { tx, contractId, payerId } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const extra = { newPayer: PERSON };
    const loose = await ledgerPage(scene);
    const early = newCharge({ enrollmentId: first(loose) });
    await assert.rejects(loose.save(plus(loose.ledger, early), extra), /sem matrícula/);
    await tx.registration.create({
      data: {
        studentId,
        startsOn: new Date("2025-12-01"),
        endsOn: new Date("2026-06-30"),
        contracts: { connect: { id: contractId } },
      },
    });
    const page = await ledgerPage(scene);
    for (const kind of ["TUITION", "ENROLLMENT_FEE"] as const) {
      const row = newCharge({ kind, description: "", enrollmentId: first(page) });
      await assert.rejects(page.save(plus(page.ledger, row), extra), /pagador do contrato/);
    }
    await assert.rejects(page.save(page.ledger, extra), /Nenhuma cobrança nova/);
    const row = newCharge({ enrollmentId: first(page) });
    await assertAdds(page, { ...plus(page.ledger, row), extra });
    assert.equal(await payerOfCharge(scene, row.id), PERSON.name);
    assert.deepEqual(page.ledger.details.chargePayers[row.id]?.name, PERSON.name);
    assert.equal(page.ledger.details.payer?.id, payerId);
    const stageId = await catalogBook(scene);
    const book = bookRow({ enrollmentId: first(page) });
    const { id } = page.ledger.details.chargePayers[row.id]!;
    await assertAdds(page, {
      ...plus(page.ledger, book),
      extra: { ...sold(stageId, [book]), payerId: id },
    });
    assert.equal(await payerOfCharge(scene, book.id), PERSON.name);
    assert.equal(page.charge(book.id).enrollmentId, first(page));
  });
});

const orderOf = async (scene: Scene, ids: string[]): Promise<[number, number | null][]> => {
  const rows = await scene.tx.installment.findMany({
    where: { id: { in: ids } },
    orderBy: { dueDate: "asc" },
    select: { orderId: true, sequenceNumber: true, order: { select: { installmentCount: true } } },
  });
  return rows.map((row) => [row.sequenceNumber, row.order.installmentCount]);
};

void test("a charge in installments is one sale, and three charges stay three", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const { payerId } = scene;
    for (const kind of ["OTHER", "TUITION"] as const) {
      const rows = three({ kind, description: kind === "OTHER" ? "Curso de férias" : "" });
      const chargeIds = rows.map(({ id }) => id);
      await assertAdds(page, {
        ...plus(page.ledger, ...rows),
        extra: { payerId, sales: [{ chargeIds }] },
      });
      const together = await orderOf(scene, chargeIds);
      assert.deepEqual(
        together.toSorted(([left], [right]) => left - right),
        [
          [1, 3],
          [2, 3],
          [3, 3],
        ],
      );
      const alone = three({ kind, description: "Aula" });
      await assertAdds(page, { ...plus(page.ledger, ...alone), extra: { payerId } });
      assert.deepEqual(
        await orderOf(
          scene,
          alone.map(({ id }) => id),
        ),
        [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
      );
    }
    const mixed = [newCharge({}), newCharge({ kind: "TUITION" })];
    await assert.rejects(
      page.save(plus(page.ledger, ...mixed), {
        payerId,
        sales: [{ chargeIds: mixed.map(({ id }) => id) }],
      }),
      /mesmo tipo/,
    );
  });
});

void test("a sale above what the system holds is refused before it is written", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const { payerId } = scene;
    const huge = three({ kind: "MATERIAL", description: "Livro usado", cents: 1_500_000_000 });
    await assert.rejects(
      page.save(plus(page.ledger, ...huge), { payerId }),
      /soma .* passa do limite de R\$\s21\.474\.836,47/,
    );
    const stageId = await catalogBook(scene);
    await assert.rejects(
      page.save(plus(page.ledger, ...huge), { payerId, ...sold(stageId, huge) }),
      /soma .* passa do limite/,
    );
  });
});

void test("someone already on record is offered, and never joined by itself", async () => {
  await scenario(contract, async (scene) => {
    const { tx, service } = scene;
    const page = await ledgerPage(scene, await student(scene));
    const add = (extra: Extra): Promise<StudentLedger> =>
      page.save(plus(page.ledger, newCharge({})), extra);
    await add({ newPayer: PERSON });
    const same = { ...PERSON, name: "Tia repetida", documentNumber: "529.982.247-25" };
    const known = await service.payersWithDocument({ documentNumber: same.documentNumber });
    assert.deepEqual(
      known.map(({ name }) => name),
      [PERSON.name],
    );
    await assert.rejects(add({ newPayer: same }), /já é de Tia de teste/);
    await add({ payerId: known[0]!.id });
    assert.equal(await people(scene), 1);
    await add({
      newPayer: { ...same, documentNumber: PERSON.documentNumber },
      payerIsAnother: true,
    });
    assert.equal(await people(scene), 2);
  });
});
