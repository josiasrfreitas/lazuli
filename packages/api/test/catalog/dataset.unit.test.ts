import assert from "node:assert/strict";
import { it } from "node:test";
import * as api from "@lazuli/api";
import { finance } from "../../src/finance/index.js";
import { projectDataset } from "../../src/catalog/dataset.js";
import { requestSchema } from "../../src/catalog/datasets/receivables.js";
import { identity, unreachableDatabase, type Profile } from "../support/catalog-probes.js";

const base = { dataset: "recebiveis", groupBy: ["pagador"], measures: ["saldo"] };
const refused = { status: "invalid", message: "Consulta indisponível." };
const filter = { column: "situacao", operator: "eq", value: "PAID" };
async function reject(fields: object, profile: Profile = "ADMIN"): Promise<void> {
  const result = await api.runDataset(
    { db: unreachableDatabase, staffUser: identity(profile), client: "chat" },
    { ...base, ...fields },
  );
  assert.deepEqual(result, refused);
}
void it("rejects unknown, ill-typed and oversized requests before reading", async () => {
  for (const fields of [
    { dataset: "outro" },
    { client: "app" },
    { groupBy: ["nome"] },
    { measures: ["__proto__"] },
    { groupBy: ["pagador_id"] },
    { sort: { column: "pagador_id", direction: "asc" } },
    { measures: [] },
    { measures: ["ticket"] },
    { filters: [{ ...filter, column: "saldo" }] },
    { filters: [{ ...filter, operator: "like" }] },
    { filters: [{ ...filter, value: 1 }] },
    { filters: [{ ...filter, value: "X" }] },
    { filters: [{ ...filter, column: "pagador" }] },
    { period: { from: "2026-02", to: "2026-01" } },
    { period: { from: "2000-01", to: "2026-01" } },
    { sort: { column: "previsto", direction: "asc" } },
    { sort: { column: "saldo", direction: "random" } },
    { groupBy: ["mes", "mes"] },
    { limit: 501 },
    { limit: 0 },
    { limit: 1.5 },
    { filters: Array.from({ length: 1000 }, () => filter) },
  ])
    await reject(fields);
});
void it("keeps school totals, unauthorized columns and unknown columns indistinguishable", async () => {
  for (const role of ["SECRETARY", "TEACHER", "ANON"] as const) await reject({}, role);
  await reject({ measures: ["previsto"] }, "COORDINATOR");
  await reject({ measures: ["outra"] }, "COORDINATOR");
  await reject({ groupBy: [] }, "COORDINATOR");
});

void it("explains the group limit without exposing rows", () => {
  const result = projectDataset(
    requestSchema.parse(base),
    Array.from({ length: 501 }, () => ({})),
  );
  assert.equal(result.status, "invalid");
  assert.equal(result.code, "too_many_groups");
  assert.match(result.message, /500.*filtro/u);
});

void it("uses the full groups before limit and never projects the hidden payer count", () => {
  const input = requestSchema.parse({ ...base, groupBy: ["mes"], limit: 1 });
  const rows = [{ mes: "2020-01", saldo: 120, pagadores: 5 }];
  const five = projectDataset(input, rows);
  assert.equal(five.status, "ok");
  assert.deepEqual(
    five.definitions?.map((field) => field.name),
    ["saldo"],
  );
  assert.match(five.definitions[0]!.description, /falta receber/u);
  assert.deepEqual(five.model.rows, [{ mes: "2020-01", saldo: 120 }]);
  rows.push({ mes: "2020-02", saldo: 10, pagadores: 4 });
  const mixed = projectDataset(input, rows);
  assert.equal(mixed.status, "ok");
  assert.deepEqual(mixed.rows, five.rows);
  assert.deepEqual(mixed.model.rows, mixed.rows);
  assert.equal(mixed.model.columns[1]!.sum, 130);
});

void it("exports one dataset entry and requires a timed read-only transaction before ledger access", async () => {
  assert.deepEqual(
    Object.keys(api).filter((name) => /dataset/iu.test(name)),
    ["runDataset"],
  );
  const calls: string[] = [];
  const transaction = new Proxy(unreachableDatabase, {
    get(_target, key) {
      if (key === "$executeRaw")
        return (statement: TemplateStringsArray): Promise<number> => {
          calls.push(statement.join(""));
          return Promise.resolve(0);
        };
      if (key === "$kysely") calls.push("ledger");
      throw new Error("No database in this probe");
    },
  });
  const db = new Proxy(unreachableDatabase, {
    get(_target, key) {
      if (key === "$transaction")
        return (read: (tx: typeof transaction) => Promise<object>): Promise<object> =>
          read(transaction);
      throw new Error("Outer client used");
    },
  });
  const actor = identity("ADMIN")!;
  await assert.rejects(finance(db, actor.id).receivablesDataset(), /bound read-only transaction/u);
  const result = await api.runDataset({ db, staffUser: actor, client: "chat" }, base);
  assert.equal(result.status, "error");
  assert.deepEqual(calls, [
    "SET TRANSACTION READ ONLY",
    "SET LOCAL statement_timeout = '2s'",
    "ledger",
  ]);
  await assert.rejects(
    finance(transaction, actor.id).receivablesDataset(),
    /bound read-only transaction/u,
  );
});

void it("shows exact scalar totals across snapshots", () => {
  const request = requestSchema.parse({ ...base, groupBy: [] });
  const first = projectDataset(request, [{ saldo: 500, pagadores: 1 }]);
  const later = projectDataset(request, [{ saldo: 600, pagadores: 6 }]);
  assert.equal(first.status, "ok");
  assert.equal(later.status, "ok");
  assert.deepEqual(first.model.rows, [{ saldo: 500 }]);
  assert.deepEqual(later.model.rows, [{ saldo: 600 }]);
});
