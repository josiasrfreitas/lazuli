import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { createCatalogClientForRequest } from "@lazuli/api";
import type { CatalogResult } from "../../src/catalog/run.js";
import type { Row } from "../../src/catalog/definition.js";
import { readDataset } from "../support/receivables-query.js";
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
  await allocateInstallment({ payerId, installmentId: order.installmentIds[0]!, amounts: [2500] });
});
void after(async () => {
  await cleanInstallmentsTestData();
  await db.$disconnect();
});

type Success = Extract<CatalogResult, { status: "ok" }>;
async function query(fields: object): Promise<Success> {
  const result = await readDataset({ db, ...identity }, { ...base, ...fields });
  assert.equal(result.status, "ok");
  return result;
}
async function fixed(key: string): Promise<Row[]> {
  const result = await catalog.run(key);
  assert.equal(result.status, "ok");
  return result.rows;
}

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
    { pagador: INSTALLMENTS_PREFIX + "F", mes: "2020-02", saldo: 475 },
  ]);
  assert.equal(third.model.rows, undefined);
  assert.equal(JSON.stringify(third.model).includes(INSTALLMENTS_PREFIX), false);
});

void it("counts distinct payers and gives identical private shapes for one payer and none", async () => {
  const whole = await query({});
  assert.deepEqual(whole.model.rows, [{ saldo: 975 }]);
  const mixed = await query({ groupBy: ["mes"] });
  assert.equal(mixed.model.rows, undefined);
  const filtered = (value: string): Promise<Success> =>
    query({ filters: [{ column: "pagador", operator: "eq", value }] });
  const one = await filtered(payerId);
  assert.deepEqual(one.rows, [{ saldo: 475 }]);
  const none = await filtered(crypto.randomUUID());
  assert.deepEqual(one.model, none.model);
  assert.equal(one.model.columns[0]!.sum, undefined);
});
