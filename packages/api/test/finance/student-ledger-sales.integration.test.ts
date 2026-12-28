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
import { ADMIN, callHttpMutation, ensureAdminUser } from "../support/finance-test-support.js";
import { ledgerPage, newCharge, type LedgerPage } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

const first = (page: LedgerPage): string => page.ledger.enrollments[0]!.id;
const sold = (stageId: string, rows: LedgerCharge[]): Extra => ({
  books: [{ stageIds: [stageId], chargeIds: rows.map(({ id }) => id) }],
});
const bookRow = (change: Partial<LedgerCharge>): LedgerCharge =>
  newCharge({ kind: "MATERIAL", description: "Essentials 1", ...change });
const edited = (page: LedgerPage, rows: LedgerCharge[]): Facts => ({
  enrollments: page.ledger.enrollments,
  charges: page.ledger.charges.map((row) => rows.find(({ id }) => id === row.id) ?? row),
});
const changed = (
  page: LedgerPage,
  { ids, ...change }: Partial<LedgerCharge> & { ids: string[] },
): Facts =>
  edited(
    page,
    ids.map((id) => ({ ...page.charge(id), ...change })),
  );
const canceled = (page: LedgerPage, ids: string[]): Facts => changed(page, { ids, canceled: true });
/** A refusal takes back what the request had written, as its own transaction would. */
async function refused(
  { tx }: Scene,
  { work, says }: { work: () => Promise<StudentLedger>; says: RegExp },
): Promise<void> {
  await tx.$executeRaw`SAVEPOINT refused`;
  await assert.rejects(work(), says);
  await tx.$executeRaw`ROLLBACK TO SAVEPOINT refused`;
}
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
    await assertAdds(page, changed(page, { ids, canceled: true, bookKept: true }));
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
    await refused(scene, {
      work: () => loose.save(plus(loose.ledger, early), extra),
      says: /sem matrícula/,
    });
    await tx.registration.create({
      data: {
        studentId,
        startsOn: new Date("2025-12-01"),
        endsOn: new Date("2026-06-30"),
        contract: { connect: { id: contractId } },
      },
    });
    const page = await ledgerPage(scene);
    for (const kind of ["TUITION", "ENROLLMENT_FEE"] as const) {
      const row = newCharge({ kind, description: "", enrollmentId: first(page) });
      await refused(scene, {
        work: () => page.save(plus(page.ledger, row), extra),
        says: /pagador do contrato/,
      });
    }
    await refused(scene, {
      work: () => page.save(page.ledger, extra),
      says: /Nenhuma cobrança nova/,
    });
    assert.equal(await people(scene), 0);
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
    const { service } = scene;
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

void test("an additional RG finds the person in both directions", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const add = (newPayer: NonNullable<Extra>["newPayer"]): Promise<StudentLedger> =>
      page.save(plus(page.ledger, newCharge({})), { newPayer });
    const byRg = { ...PERSON, documentType: "RG" as const, documentNumber: "12.345.678-X" };
    await add(byRg);
    const byCpf = { ...PERSON, name: "Tia repetida", additionalRg: "12345678x" };
    await refused(scene, { work: () => add(byCpf), says: /já é de Tia de teste/ });
    const known = await scene.service.payersWithDocument({ additionalRg: byCpf.additionalRg });
    assert.equal(known.length, 1);
    await add({ ...byCpf, name: "Tio de teste", additionalRg: "98.765.432-1" });
    await refused(scene, {
      work: () => add({ ...byRg, documentNumber: "987654321" }),
      says: /já é de Tio de teste/,
    });
  });
});

/** The school's prices exist only inside the transaction. */
async function withPrices(scene: Scene): Promise<void> {
  const prices = {
    adultMaterialCashPriceCents: 30_000,
    childMaterialCashPriceCents: 20_000,
    materialCardFeeRates: { "3": 5 },
    materialCardFeePct: 0,
    adultMaterialInstallments: 1,
    adultMaterialInstallmentCents: 30_000,
    childMaterialInstallments: 1,
    childMaterialInstallmentCents: 20_000,
  };
  const where = { id: "singleton" };
  await scene.tx.financeSettings.upsert({
    where,
    create: { ...where, ...prices },
    update: prices,
  });
}

void test("several books in one sale keep the list price, the scholarship and the plan", async () => {
  await scenario(contract, async (scene) => {
    await withPrices(scene);
    const page = await ledgerPage(scene);
    const stageIds = [
      await catalogBook(scene, "Essentials 1"),
      await catalogBook(scene, "Essentials 2"),
    ];
    const enrollmentId = first(page);
    const rows = [10_000, 20_000].map((cents, index) =>
      bookRow({ cents, enrollmentId, due: `2026-0${index + 2}-10` }),
    );
    const chargeIds = rows.map(({ id }) => id);
    const scholarship = { scholarshipPct: 50, scholarshipAgreement: "Irmãos na escola" };
    const planned = [{ chargeId: chargeIds[1]!, method: "CREDIT", installments: 3 }];
    const book = { stageIds, chargeIds, seenPriceCents: 60_000, ...scholarship, planned };
    const wanted = plus(page.ledger, ...rows);
    await assert.rejects(
      page.save(wanted, { books: [{ ...book, scholarshipPct: 40 }] }),
      /600,00 ficam em R\$\s360,00, e as parcelas somam R\$\s300,00/,
    );
    await assertAdds(page, { ...wanted, extra: { books: [book] } });
    const sale = await scene.tx.materialOrder.findFirstOrThrow({
      where: { order: { installments: { some: { id: chargeIds[0]! } } } },
      include: { items: { orderBy: { position: "asc" } } },
    });
    assert.deepEqual(
      sale.items.map((item) => item.stageId),
      stageIds,
    );
    assert.equal(sale.listPriceCents, 60_000);
    assert.equal(sale.priceOverrideCents, null);
    assert.equal(sale.scholarshipPct.toNumber(), 50);
    assert.equal(sale.scholarshipAgreement, scholarship.scholarshipAgreement);
    assert.equal(sale.chargedAmountCents, 30_000 + sale.cardFeeCents!);
    const plan = page.ledger.details.planned[chargeIds[1]!];
    assert.deepEqual(
      [plan?.method, plan?.installments, plan?.feePct, plan?.feeCents],
      ["CREDIT", 3, 5, sale.cardFeeCents],
    );
    assert.ok(sale.cardFeeCents! > 0);
    assert.deepEqual(page.ledger.details.soldBooks.map(({ name }) => name).toSorted(), [
      "Essentials 1",
      "Essentials 2",
    ]);
    const books = await scene.tx.contractBook.findMany({ where: { contractId: scene.contractId } });
    assert.deepEqual(books.map((row) => row.stageId).toSorted(), stageIds.toSorted());
  });
});

void test("the signed order stays with its charge", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const row = newCharge({});
    const signedOrderArtifactId = "7e6f33af-cb96-4c78-8917-bced0ea724f9";
    await assertAdds(page, {
      ...plus(page.ledger, row),
      extra: { payerId: scene.payerId, sales: [{ chargeIds: [row.id], signedOrderArtifactId }] },
    });
    const { order } = await scene.tx.installment.findUniqueOrThrow({
      where: { id: row.id },
      select: { order: { select: { signedOrderArtifactId: true } } },
    });
    assert.equal(order.signedOrderArtifactId, signedOrderArtifactId);
  });
});

void test("the page reads the refusal of a field, and not the code of it", async () => {
  await ensureAdminUser();
  const id = "7e6f33af-cb96-4c78-8917-bced0ea724f9";
  const send = async (change: object): Promise<string> => {
    const response = await callHttpMutation({
      path: "finance.saveStudentLedger",
      staffUser: ADMIN,
      body: {
        studentId: id,
        commandId: id,
        version: "v1",
        text: "Cobrança lançada",
        enrollments: { put: [], remove: [] },
        charges: { put: [{ ...newCharge({}), ...change }], remove: [] },
      },
    });
    const { error } = (await response.json()) as { error: { json: { message: string } } };
    return error.json.message;
  };
  assert.equal(await send({ cents: -1 }), "O valor não pode ser negativo.");
  assert.equal(
    await send({ description: "a".repeat(121) }),
    "Use até 120 caracteres na descrição.",
  );
  assert.equal(await send({ kind: "?" }), "Tipo inválido.");
});

void test("a price that changed since the page was opened is refused with the new one", async () => {
  await scenario(contract, async (scene) => {
    await withPrices(scene);
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene, "Essentials 1");
    const row = bookRow({ cents: 30_000, enrollmentId: first(page), due: "2026-02-10" });
    const wanted = plus(page.ledger, row);
    const sell = (seenPriceCents: number | null): Promise<StudentLedger> =>
      page.save(wanted, { books: [{ stageIds: [stageId], chargeIds: [row.id], seenPriceCents }] });
    const { ledger } = page;
    await refused(scene, {
      work: () => sell(28_000),
      says: /era R\$\s280,00 e agora é R\$\s300,00\. Nada foi salvo/,
    });
    await refused(scene, { work: () => sell(null), says: /não tinha preço e agora é R\$\s300,00/ });
    assert.deepEqual(await page.reload(), ledger);
    await sell(30_000);
    assert.equal(page.charge(row.id).cents, 30_000);
  });
});

void test("another copy of a book costs the price of today, and not what the contract agreed", async () => {
  await scenario(contract, async (scene) => {
    await withPrices(scene);
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene);
    const { contractId } = scene;
    await scene.tx.contractBook.create({
      data: { contractId, semester: 1, stageId, agreedPriceCents: 25_000 },
    });
    await page.reload();
    const sell = (seenPriceCents: number, soldBeforeIds?: string[]): Facts & { extra: Extra } => {
      const row = bookRow({ cents: seenPriceCents, enrollmentId: first(page) });
      const book = { stageIds: [stageId], chargeIds: [row.id], seenPriceCents };
      return {
        ...plus(page.ledger, row),
        extra: { books: [{ ...book, ...(soldBeforeIds && { soldBeforeIds }) }] },
      };
    };
    await assertAdds(page, sell(25_000));
    const [sale] = page.ledger.details.soldBooks;
    await assertAdds(page, sell(30_000, [sale!.orderId]));
  });
});

void test("a student without a contract buys a book with part of a scholarship", async () => {
  await scenario(contract, async (scene) => {
    await withPrices(scene);
    const page = await ledgerPage(scene, await student(scene));
    const stageId = await catalogBook(scene);
    const rows = ["2026-02-10", "2026-03-10"].map((due) => bookRow({ due, cents: 11_250 }));
    const book = {
      stageIds: [stageId],
      chargeIds: rows.map(({ id }) => id),
      seenPriceCents: 30_000,
      priceCents: 30_000,
      scholarshipPct: 25,
      scholarshipAgreement: "Irmãos na escola",
    };
    await assertAdds(page, {
      ...plus(page.ledger, ...rows),
      extra: { newPayer: PERSON, books: [book] },
    });
    assert.equal(await people(scene), 1);
  });
});
