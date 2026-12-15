import { prismaChatStore } from "../../src/chat/store.js";
import {
  memoryChatStore,
  scriptedChatModel,
  datasetStep,
  textStep,
  memoryResponder,
  chatRequest,
} from "../support/chat-test-support.js";
import { seedOwnedClass, cleanReportsDatabase } from "../support/reports-test-support.js";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { db } from "@lazuli/db";
import { createCatalogClientForRequest, runDataset } from "@lazuli/api";
import type { CatalogResult } from "../../src/catalog/run.js";
import type { Row } from "../../src/catalog/definition.js";
import { staff } from "../support/catalog-probes.js";
import {
  allocateInstallment,
  createInstallmentOrder,
  cleanInstallmentsTestData,
  INSTALLMENTS_PREFIX,
} from "../support/finance-installments-test-support.js";

const identity = { staffUser: staff("ADMIN"), client: "chat" } as const;
const catalog = createCatalogClientForRequest({ db, staffUser: identity.staffUser });
const base = { dataset: "recebiveis", groupBy: [], measures: ["saldo"] };
const overdue = { column: "situacao", operator: "eq", value: "OVERDUE" };
const period = { from: "2020-01", to: "2020-02" };
let payerId: string;

void after(async () => {
  await cleanInstallmentsTestData();
  await db.$disconnect();
});

type Success = Extract<CatalogResult, { status: "ok" }>;
async function query(fields: object): Promise<Success> {
  const result = await runDataset({ db, ...identity }, { ...base, ...fields });
  assert.equal(result.status, "ok");
  return result;
}
async function fixed(key: string): Promise<Row[]> {
  const result = await catalog.run(key);
  assert.equal(result.status, "ok");
  return result.rows;
}

void describe("active installment fixtures", () => {
  void before(async () => {
    await cleanInstallmentsTestData();
    for (const payerName of ["A", "B", "C", "D", "E"])
      await createInstallmentOrder({ payerName, dueDate: "2020-01-10" });
    const order = await createInstallmentOrder({
      payerName: "F",
      installmentCount: 5,
      dueDate: "2020-02-10",
    });
    payerId = order.payerId;
    await allocateInstallment({
      payerId,
      installmentId: order.installmentIds[0]!,
      amounts: [2500],
    });
  });
  void it("keeps unassigned tuition and reconciles monthly ticket per distinct payer", async () => {
    const { rows } = await query({ groupBy: ["mes", "turma"], measures: ["previsto", "ticket"] });
    assert.deepEqual(rows, [
      { mes: "2020-01", turma: "Sem turma", previsto: 500, ticket: 100 },
      { mes: "2020-02", turma: "Sem turma", previsto: 500, ticket: 500 },
    ]);
  });
  void it("reconciles due year and order kind across multiple dimensions", async () => {
    const { rows } = await query({ groupBy: ["ano", "tipo_cobranca", "situacao", "mes"] });
    const balances = await fixed("saldo_vencido");
    assert.deepEqual(rows, [
      { ano: "2020", tipo_cobranca: "TUITION", situacao: "OVERDUE", mes: "2020-01", saldo: 500 },
      { ano: "2020", tipo_cobranca: "TUITION", situacao: "OVERDUE", mes: "2020-02", saldo: 475 },
    ]);
    assert.equal(
      rows.reduce((sum, row) => sum + Number(row.saldo), 0),
      balances[0]!.saldo,
    );
  });

  void it("reconciles parcelas_vencidas, saldo_vencido and the overdue total of posicao_recebiveis", async () => {
    const { rows } = await query({
      filters: [overdue],
      measures: ["saldo", "pagadores", "parcelas"],
    });
    const installments = await fixed("parcelas_vencidas");
    const [balance] = await fixed("saldo_vencido");
    assert.ok(balance);
    const [snapshot] = await fixed("posicao_recebiveis");
    assert.ok(snapshot);
    assert.deepEqual(rows, [{ saldo: 975, pagadores: 6, parcelas: 10 }]);
    assert.equal(
      rows[0]!.saldo,
      installments.reduce((sum, row) => sum + Number(row.saldo), 0),
    );
    assert.equal(rows[0]!.parcelas, installments.length);
    assert.equal(rows[0]!.saldo, balance.saldo);
    assert.equal(rows[0]!.pagadores, balance.pagadores);
    assert.equal(rows[0]!.saldo, snapshot.vencido);
  });

  void it("reconciles due-month measures of receita_mensal and answers three new combinations", async () => {
    const monthly = await catalog.run("receita_mensal", { period });
    assert.equal(monthly.status, "ok");
    const { rows } = await query({ period, groupBy: ["mes"], measures: ["previsto", "saldo"] });
    assert.deepEqual(
      rows,
      monthly.rows.map((row) => ({ mes: row.mes, previsto: row.previsto, saldo: row.em_aberto })),
    );
    const first = await query({
      period,
      filters: [overdue],
      groupBy: ["mes"],
      measures: ["saldo", "pagadores"],
    });
    assert.deepEqual(first.rows, [
      { mes: "2020-01", saldo: 500, pagadores: 5 },
      { mes: "2020-02", saldo: 475, pagadores: 1 },
    ]);
    const second = await query({
      groupBy: ["mes", "situacao"],
      measures: ["parcelas", "previsto"],
      sort: { column: "mes", direction: "desc" },
      limit: 1,
    });
    assert.deepEqual(second.rows, [
      { mes: "2020-02", situacao: "OVERDUE", parcelas: 5, previsto: 500 },
    ]);
    const third = await query({
      groupBy: ["pagador", "mes"],
      measures: ["saldo"],
      sort: { column: "saldo", direction: "desc" },
      limit: 1,
    });
    assert.deepEqual(third.rows, [
      { pagador: INSTALLMENTS_PREFIX + "F", pagador_id: payerId, mes: "2020-02", saldo: 475 },
    ]);
    assert.equal(third.model.rows, undefined);
    assert.equal(JSON.stringify(third.model).includes(INSTALLMENTS_PREFIX), false);
  });

  void it("counts distinct payers and gives identical private shapes for one payer and none", async () => {
    const whole = await query({});
    assert.deepEqual(whole.model.rows, [{ saldo: 975 }]);
    const filteredWhole = await query({ filters: [overdue] });
    assert.deepEqual(filteredWhole.rows, whole.rows);
    assert.equal(filteredWhole.model.rows, undefined);
    assert.equal(filteredWhole.model.columns[0]!.sum, undefined);
    const mixed = await query({ groupBy: ["mes"] });
    assert.deepEqual(mixed.model.rows, mixed.rows);
    const filtered = (value: string): Promise<Success> =>
      query({ filters: [{ column: "pagador", operator: "eq", value }] });
    const one = await filtered(payerId);
    assert.deepEqual(one.rows, [{ saldo: 475 }]);
    const none = await filtered(crypto.randomUUID());
    assert.deepEqual(one.model, none.model);
    assert.equal(one.model.columns[0]!.sum, undefined);
  });
});

for (const parent of ["order", "payer"] as const) {
  void it(`records the known overdue difference for a soft-deleted ${parent}`, async () => {
    await cleanInstallmentsTestData();
    const order = await createInstallmentOrder({ dueDate: "2020-02-10" });
    const request = { filters: [overdue], measures: ["saldo", "pagadores", "parcelas"] };
    const active = await query(request);
    assert.deepEqual(active.rows, [{ saldo: 100, pagadores: 1, parcelas: 1 }]);
    const data = { deletedAt: new Date() };
    await (parent === "order"
      ? db.order.update({ where: { id: order.orderId }, data })
      : db.payer.update({ where: { id: order.payerId }, data }));
    assert.equal(await db.installment.count({ where: { orderId: order.orderId } }), 1);
    const deleted = await query(request);
    const [balance] = await fixed("saldo_vencido");
    const installments = await fixed("parcelas_vencidas");
    const [snapshot] = await fixed("posicao_recebiveis");
    assert.deepEqual(deleted.rows, [{ saldo: 0, pagadores: 0, parcelas: 0 }]);
    assert.equal(balance?.saldo, 0);
    assert.equal(balance?.pagadores, 0);
    // ledger-read currently checks cancellation but does not exclude a deleted parent.
    assert.deepEqual(
      installments.map((row) => row.saldo),
      [100],
    );
    assert.equal(snapshot?.vencido, 100);
  });
}

void it("returns sparse due months while receita_mensal fills the year", async () => {
  await cleanInstallmentsTestData();
  await createInstallmentOrder({ dueDate: "2020-02-10" });
  const year = { from: "2020-01", to: "2020-12" };
  const monthly = await catalog.run("receita_mensal", { period: year });
  assert.equal(monthly.status, "ok");
  assert.equal(monthly.rows.length, 12);
  assert.deepEqual(
    monthly.rows.map((row) => row.previsto),
    [0, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  );
  const sparse = await query({ period: year, groupBy: ["mes"], measures: ["previsto", "saldo"] });
  assert.deepEqual(sparse.rows, [{ mes: "2020-02", previsto: 100, saldo: 100 }]);
});

void it("distinguishes homonyms only in local rows and preserves the model view", async () => {
  await cleanInstallmentsTestData();
  const fixture = { payerName: "Igual", dueDate: "2020-02-10" };
  const first = await createInstallmentOrder(fixture);
  const input = { groupBy: ["pagador"] };
  const single = await query(input);
  const second = await createInstallmentOrder(fixture);
  const pair = await query(input);
  assert.deepEqual(
    pair.rows,
    [first.payerId, second.payerId]
      .toSorted()
      .map((id) => ({ pagador: INSTALLMENTS_PREFIX + "Igual", pagador_id: id, saldo: 100 })),
  );
  assert.equal(pair.columns.find((col) => col.name === "pagador_id")?.identifiesPerson, true);
  assert.deepEqual(pair.model, single.model);
  assert.deepEqual(pair.model.columns, [
    { label: "Pagador", type: "text", nulls: 0 },
    { label: "Saldo cobrável", type: "money", nulls: 0 },
  ]);
  assert.equal(JSON.stringify(pair.model).includes("pagador_id"), false);
  const local = await runDataset(
    { db, client: "cli", staffUser: staff("COORDINATOR") },
    { ...base, ...input },
  );
  assert.equal(local.status, "ok");
  assert.deepEqual(local.rows, pair.rows);
});

void it("assigns a due-date class once even when two enrollments overlap", async () => {
  await cleanInstallmentsTestData();
  const { classId } = await seedOwnedClass();
  const first = await db.class.findUniqueOrThrow({ where: { id: classId } });
  const order = await createInstallmentOrder({ dueDate: "2026-03-10" });
  const studentId = order.studentIds[0]!;
  const entryDate = new Date("2026-03-10");
  const end = { exitDate: new Date("2026-04-01"), exitReason: "COMPLETED" } as const;
  const request = { groupBy: ["turma"], measures: ["previsto"] };
  try {
    await db.enrollment.create({ data: { studentId, classId, entryDate, ...end } });
    const one = await query(request);
    assert.deepEqual(one.rows, [{ turma: first.portalClassName, previsto: 100 }]);
    const second = await db.class.create({
      data: {
        ...first,
        id: crypto.randomUUID(),
        portalClassName: first.portalClassName + " B",
        internalCode: first.internalCode + " B",
      },
    });
    const enrollment = await db.enrollment.create({
      data: { studentId, classId: second.id, entryDate, ...end },
    });
    const many = await query(request);
    const full = await query({
      groupBy: ["mes", "ano", "tipo_cobranca", "situacao", "pagador", "turma"],
      measures: ["ticket", "saldo"],
    });
    assert.equal(full.rows.length, 1);
    assert.equal(full.rows[0]!.ticket, 100);
    assert.equal(full.rows[0]!.turma, "Várias turmas");
    assert.equal(full.model.rows, undefined);
    assert.deepEqual(many.rows, [{ turma: "Várias turmas", previsto: 100 }]);
    assert.deepEqual(one.model.rows, [{ turma: "GRE66S1", previsto: 100 }]);
    assert.deepEqual(many.model.rows, many.rows);
    await db.enrollment.update({
      where: { id: enrollment.id },
      data: { entryDate: new Date("2026-02-10"), exitDate: entryDate, exitReason: "TRANSFERRED" },
    });
    const exited = await query(request);
    assert.deepEqual(exited.rows, one.rows);
  } finally {
    await db.enrollment.deleteMany({ where: { studentId: { in: order.studentIds } } });
    await cleanReportsDatabase();
  }
});

void it("exposes only counts and totals across empty and populated private ledgers", async () => {
  await cleanInstallmentsTestData();
  const now = new Date("2026-12-13T15:00:00Z");
  const usage = { input: 10, output: 5 };
  const verify = async (populated: boolean): Promise<string> => {
    const store = memoryChatStore();
    store.dataset = prismaChatStore(db).dataset!;
    const model = scriptedChatModel([
      datasetStep({ groupBy: ["pagador"], measures: ["parcela.saldo"] }, usage),
      textStep("Veja a tabela.", usage),
    ]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      { db, staffUser: staff("SYSTEM_ADMIN"), now },
      chatRequest({ question: "Saldo por pagador?" }),
    );
    const body = await response.text();
    assert.equal(body.includes("Privado"), populated);
    assert.equal(model.doStreamCalls.length, 2);
    const review = JSON.stringify(model.doStreamCalls[1]?.prompt);
    assert.doesNotMatch(review, /Privado|pagador_id/u);
    assert.match(review, /withheld/u);
    return JSON.stringify(model.doStreamCalls[0]);
  };
  const empty = await verify(false);
  await createInstallmentOrder({ payerName: "Privado", dueDate: "2020-02-10" });
  assert.equal(await verify(true), empty);
});

void it("reconciles tuition and material across years and rounds fractional monthly tickets", async () => {
  await cleanInstallmentsTestData();
  const dueDate = "2020-01-10";
  await createInstallmentOrder({ dueDate, amountCents: 10001, kind: "TUITION" });
  await createInstallmentOrder({ dueDate, amountCents: 10000, kind: "MATERIAL" });
  await createInstallmentOrder({ dueDate: "2021-01-10", amountCents: 8000, kind: "MATERIAL" });
  const split = await query({ groupBy: ["ano", "tipo_cobranca"] });
  assert.deepEqual(split.rows, [
    { ano: "2020", tipo_cobranca: "TUITION", saldo: 100.01 },
    { ano: "2020", tipo_cobranca: "MATERIAL", saldo: 100 },
    { ano: "2021", tipo_cobranca: "MATERIAL", saldo: 80 },
  ]);
  const [balance] = await fixed("saldo_vencido");
  assert.equal(
    split.rows.reduce((sum, row) => sum + Number(row.saldo), 0),
    balance!.saldo,
  );
  const monthly = await query({ groupBy: ["mes"], measures: ["previsto", "ticket"] });
  assert.deepEqual(monthly.rows, [
    { mes: "2020-01", previsto: 200.01, ticket: 100.01 },
    { mes: "2021-01", previsto: 80, ticket: 80 },
  ]);
});
