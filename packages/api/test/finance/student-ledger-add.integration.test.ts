import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { stretched, withPaidAddition } from "@lazuli/domain/student-ledger";
import {
  saveStudentLedgerInputSchema,
  type LedgerCharge,
  type StudentLedger,
} from "@lazuli/validators";
import {
  acquired,
  assertAdds,
  catalogBook,
  contract,
  factsOf,
  lastChange,
  payerOf,
  PERSON,
  plus,
  student,
  three,
  TODAY,
  type Extra,
  type Facts,
} from "../support/ledger-sales.js";
import { ledgerPage, newCharge } from "../support/ledger-scenario.js";
import { now, scenario } from "../support/restructure-scenario.js";

void after(() => db.$disconnect());

void test("a new student gets every kind of charge, with a payer who was not on record", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    assert.equal(payerOf(page), null);
    await assert.rejects(page.save(plus(page.ledger, newCharge({}))), /Escolha quem paga/);
    const fee = newCharge({ kind: "ENROLLMENT_FEE", description: "" });
    await assertAdds(page, { ...plus(page.ledger, fee), extra: { newPayer: PERSON } });
    const payer = payerOf(page);
    assert.ok(payer);
    assert.equal(payer.name, PERSON.name);
    assert.equal(
      await scene.tx.payer.count({ where: { documentNumber: PERSON.documentNumber } }),
      1,
    );
    // From here on the ledger knows who pays.
    await assertAdds(page, plus(page.ledger, newCharge({ kind: "TUITION", description: "" })));
    await assertAdds(page, plus(page.ledger, ...three({ description: "Aula extra" })));
    await assertAdds(
      page,
      plus(page.ledger, ...three({ kind: "MATERIAL", description: "Livro usado" })),
    );
    const orders = await scene.tx.order.findMany({
      where: { payerId: payer.id },
      select: { kind: true, installmentCount: true, principalAmountCents: true, contractId: true },
    });
    const books = orders.filter(({ kind }) => kind === "MATERIAL");
    assert.deepEqual(
      books.map((row) => [row.installmentCount, row.principalAmountCents]),
      [[3, 27_000]],
    );
    assert.equal(orders.filter(({ kind }) => kind === "OTHER").length, 3);
    assert.ok(orders.every(({ contractId }) => contractId === null));
  });
});

void test("a payer is one on record or a new one, and has to exist", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const wanted = plus(page.ledger, newCharge({}));
    const { payerId } = scene;
    await assert.rejects(page.save(wanted, { payerId, newPayer: PERSON }), /não os dois/);
    await assert.rejects(page.save(wanted, { payerId: randomUUID() }), /não está mais no cadastro/);
    await page.save(wanted, { payerId });
    assert.equal(page.ledger.details.payer?.id, payerId);
  });
});

void test("a catalog book in installments is one sale, acquired once paid, and goes back whole", async () => {
  await scenario(contract, async (scene) => {
    const { tx, contractId } = scene;
    const page = await ledgerPage(scene);
    const { studentId } = page;
    const stageId = await catalogBook(scene);
    const [enrollment] = page.ledger.enrollments;
    const slots = (): Promise<{ stageId: string | null }[]> =>
      tx.contractBook.findMany({ where: { contractId }, select: { stageId: true } });
    const rows = three({
      kind: "MATERIAL",
      description: "Essentials 1",
      enrollmentId: enrollment!.id,
    });
    const books = [{ stageIds: [stageId], chargeIds: rows.map(({ id }) => id) }];
    const wanted = plus(page.ledger, ...rows);
    await assertAdds(page, { ...wanted, extra: { books } });
    const sale = await tx.materialOrder.findFirstOrThrow({
      where: { stageId, order: { deletedAt: null } },
      include: { order: { include: { installments: { orderBy: { sequenceNumber: "asc" } } } } },
    });
    assert.equal(sale.order.contractId, contractId);
    assert.equal(sale.chargedAmountCents, 27_000);
    assert.deepEqual(
      sale.order.installments.map((row) => row.sequenceNumber),
      [1, 2, 3],
    );
    assert.deepEqual(await slots(), [{ stageId }]);
    assert.deepEqual(await acquired(scene, studentId), []);
    const again = newCharge({ kind: "MATERIAL", description: "Essentials 1" });
    await assert.rejects(
      page.save(plus(page.ledger, again), {
        books: [{ stageIds: [stageId], chargeIds: [again.id] }],
      }),
      /já foi vendido para este aluno/,
    );
    await page.receive({ id: rows[0]!.id, on: TODAY, cents: 9_000 });
    assert.deepEqual(await acquired(scene, studentId), [stageId]);
    await page.revert(page.ledger.changes[0]!.id, "SINCE");
    assert.deepEqual(await slots(), []);
    assert.equal(
      await tx.materialOrder.count({ where: { stageId, order: { deletedAt: null } } }),
      0,
    );
  });
});

void test("a free book has no charge, counts as acquired and can be undone and redone", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const { studentId } = page;
    const stageId = await catalogBook(scene);
    const { id: enrollmentId } = page.ledger.enrollments[0]!;
    const free = { stageIds: [stageId], chargeIds: [], enrollmentId };
    await assert.rejects(page.save(page.ledger, { books: [free] }), /precisa do motivo/);
    const books = [{ ...free, scholarshipAgreement: "Sorteio da escola" }];
    const before = page.ledger;
    await page.save(before, { books, text: "Livro sem cobrança" });
    assert.deepEqual(factsOf(page.ledger), factsOf(before));
    assert.deepEqual(await acquired(scene, studentId), [stageId]);
    const change = lastChange(page.ledger);
    await page.revert(change);
    assert.deepEqual(await acquired(scene, studentId), []);
    await page.revert(change);
    assert.deepEqual(await acquired(scene, studentId), [stageId]);
    await page.revert(change);
    // Sold another way meanwhile, the free one does not come back.
    await page.save(page.ledger, { books: [{ ...books[0]!, enrollmentId: null }] });
    await assert.rejects(page.revert(change), /já foi vendido .* use “Lançar cobrança”/);
  });
});

void test("a lost book is sold again once the last sale is confirmed, each with its own order", async () => {
  await scenario(contract, async (scene) => {
    const { tx, contractId } = scene;
    const page = await ledgerPage(scene);
    const stageId = await catalogBook(scene);
    const { id: enrollmentId } = page.ledger.enrollments[0]!;
    const copy = (soldBeforeId?: string): Facts & { extra: Extra } => {
      const row = newCharge({ kind: "MATERIAL", description: "Essentials 1", enrollmentId });
      const books = [
        {
          stageIds: [stageId],
          chargeIds: [row.id],
          ...(soldBeforeId && { soldBeforeIds: [soldBeforeId] }),
        },
      ];
      return { ...plus(page.ledger, row), extra: { books } };
    };
    const last = (): string | undefined =>
      page.ledger.details.soldBooks.find((row) => row.stageId === stageId)?.orderId;
    const sell = async (): Promise<string> => {
      const { extra, ...wanted } = copy(last());
      await page.save(wanted, extra);
      return lastChange(page.ledger);
    };
    const standing = async (): Promise<[number, number]> => [
      await tx.materialOrder.count({ where: { stageId, order: { deletedAt: null } } }),
      await tx.contractBook.count({ where: { contractId, stageId } }),
    ];
    const first = await sell();
    const firstOrder = last();
    const { extra, ...unconfirmed } = copy();
    await assert.rejects(
      page.save(unconfirmed, extra),
      /Essentials 1 já foi vendido para este aluno em \d{2}\/\d{2}\/\d{4}\. Para vender outro/,
    );
    await assertAdds(page, copy(last()));
    const second = lastChange(page.ledger);
    assert.notEqual(last(), firstOrder);
    // Only who saw the newest sale confirms the next one.
    const { extra: old, ...third } = copy(firstOrder);
    await assert.rejects(page.save(third, old), /já foi vendido/);
    assert.deepEqual(await standing(), [2, 1]);
    // In any order, the contract keeps the book while there is a copy, and loses it with the last.
    await page.revert(first);
    assert.deepEqual(await standing(), [1, 1]);
    await page.revert(first);
    assert.deepEqual(await standing(), [2, 1]);
    await page.revert(first);
    await page.revert(second);
    assert.deepEqual(await standing(), [0, 0]);
    await page.revert(second);
    await page.revert(first);
    assert.deepEqual(await standing(), [2, 1]);
  });
});

void test("a charge already paid is saved to the cent of the preview", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const { id: enrollmentId } = page.ledger.enrollments[0]!;
    const paid = (charge: LedgerCharge, [on, cents]: readonly [string, number]): Facts => {
      const next = withPaidAddition(
        { ...page.ledger, charges: [...page.ledger.charges, charge] },
        {
          chargeId: charge.id,
          id: randomUUID(),
          on,
          cents,
          method: "PIX",
          apart: { id: randomUUID(), description: "Multa e juros" },
        },
      );
      return {
        enrollments: next.enrollments,
        charges: next.charges.map((row) => ({ ...row, extended: row.extended ?? null })),
      };
    };
    const past = { due: "2026-01-10", past: true };
    for (const cents of [9_000, 4_000, 9_500])
      await assertAdds(page, paid(newCharge({ ...past, enrollmentId }), ["2026-01-10", cents]));
    // Late, on time and short tuitions follow the agreement of the contract.
    for (const [on, cents] of [
      ["2026-01-25", 30_000],
      ["2026-01-05", 27_000],
      ["2026-01-25", 10_000],
      ["2026-01-25", 31_000],
    ] as const) {
      const tuition = newCharge({
        ...past,
        kind: "TUITION",
        description: "",
        enrollmentId,
        cents: 30_000,
      });
      await assertAdds(page, paid(tuition, [on, cents]));
    }
    const stageId = await catalogBook(scene);
    const book = newCharge({
      ...past,
      kind: "MATERIAL",
      description: "Essentials 1",
      enrollmentId,
    });
    await assertAdds(page, {
      ...paid(book, ["2026-01-10", 9_000]),
      extra: { books: [{ stageIds: [stageId], chargeIds: [book.id] }] },
    });
    assert.deepEqual(await acquired(scene, page.studentId), [stageId]);
  });
});

void test("a contract takes one fee, in any number of installments", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const { id: enrollmentId } = page.ledger.enrollments[0]!;
    const fee = { kind: "ENROLLMENT_FEE" as const, description: "", enrollmentId };
    await assertAdds(page, plus(page.ledger, ...three(fee)));
    const where = { contractId: scene.contractId, kind: "ENROLLMENT_FEE" as const };
    const orders = await scene.tx.order.findMany({ where, select: { installmentCount: true } });
    assert.deepEqual(orders, [{ installmentCount: 3 }]);
    await assert.rejects(
      page.save(plus(page.ledger, newCharge(fee))),
      /já tem taxa, de R\$\s270,00\. Mude .* “Avulsa”/,
    );
  });
});

void test("a tuition after the last day takes the period with it, and undoing brings it back", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene);
    const { id: enrollmentId } = page.ledger.enrollments[0]!;
    const late = newCharge({
      kind: "TUITION",
      description: "",
      enrollmentId,
      due: "2026-08-31",
      cents: 30_000,
    });
    const wanted = stretched(plus(page.ledger, late), enrollmentId);
    assert.equal(wanted.enrollments[0]!.end, "2026-08-31");
    await assertAdds(page, wanted);
    const { endsOn } = await scene.tx.contract.findUniqueOrThrow({
      where: { id: scene.contractId },
    });
    assert.equal(endsOn?.toISOString().slice(0, 10), "2026-08-31");
  });
});

void test("a double click saves once, with the same payer, order and book", async () => {
  await scenario(contract, async (scene) => {
    const page = await ledgerPage(scene, await student(scene));
    const stageId = await catalogBook(scene);
    const book = newCharge({ kind: "MATERIAL", description: "Essentials 1" });
    const values = saveStudentLedgerInputSchema.parse({
      studentId: page.studentId,
      commandId: randomUUID(),
      version: page.ledger.version,
      text: "Livro lançado",
      enrollments: { put: [], remove: [] },
      charges: { put: [book], remove: [] },
      books: [{ stageIds: [stageId], chargeIds: [book.id], seenPriceCents: null }],
      newPayer: PERSON,
    });
    const send = (): Promise<StudentLedger> =>
      scene.service.saveStudentLedger(values, { actorName: "Financeiro", now });
    const first = await send();
    const second = await send();
    assert.equal(second.version, first.version);
    assert.equal(first.changes.length, 1);
    assert.equal(await scene.tx.materialOrder.count({ where: { stageId } }), 1);
    assert.equal(
      await scene.tx.payer.count({ where: { documentNumber: PERSON.documentNumber } }),
      1,
    );
  });
});
