import assert from "node:assert/strict";
import { it } from "node:test";
import type { CatalogResult } from "../../src/catalog/run.js";
import { runDataset } from "../../src/catalog/dataset.js";
import { identity, type Profile } from "../support/catalog-probes.js";

const base = { dataset: "recebiveis", groupBy: ["pagador"], measures: ["saldo"] };
const refused = { status: "invalid", message: "Consulta indisponível." };
const filter = { column: "situacao", operator: "eq", value: "PAID" };
async function reject(fields: object, profile: Profile = "ADMIN"): Promise<void> {
  let called = false;
  const result = await runDataset(
    {
      identity: { staffUser: identity(profile), client: "chat" },
      read: () => {
        called = true;
        return Promise.resolve([]);
      },
    },
    { ...base, ...fields },
  );
  assert.deepEqual(result, refused);
  assert.equal(called, false);
}
void it("rejects unknown, ill-typed and oversized requests before reading", async () => {
  for (const fields of [
    { dataset: "outro" },
    { client: "app" },
    { groupBy: ["nome"] },
    { measures: ["__proto__"] },
    { measures: [] },
    { filters: [{ ...filter, column: "saldo" }] },
    { filters: [{ ...filter, operator: "like" }] },
    { filters: [{ ...filter, value: 1 }] },
    { filters: [{ ...filter, value: "X" }] },
    { filters: [{ ...filter, column: "pagador" }] },
    { period: { from: "2026-02", to: "2026-01" } },
    { period: { from: "2000-01", to: "2026-01" } },
    { sort: { column: "previsto", direction: "asc" } },
    { sort: { column: "saldo", direction: "random" } },
    { groupBy: ["mes", "pagador", "situacao"] },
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
  const coordinator = { staffUser: identity("COORDINATOR"), client: "cli" } as const;
  const allowed = await runDataset(
    { identity: coordinator, read: () => Promise.resolve([]) },
    base,
  );
  assert.equal(allowed.status, "ok");
  assert.deepEqual(
    await runDataset(
      {
        identity: coordinator,
        read: () => Promise.resolve(Array.from({ length: 501 }, () => ({}))),
      },
      base,
    ),
    refused,
  );
});

void it("uses the full groups before limit and never projects the hidden payer count", async () => {
  const identityForRead = { staffUser: identity("ADMIN"), client: "chat" } as const;
  const input = { ...base, groupBy: ["mes"], limit: 1 };
  const rows = [{ mes: "2020-01", saldo: 120, pagadores: 5 }];
  const run = (): Promise<CatalogResult> =>
    runDataset({ identity: identityForRead, read: () => Promise.resolve(rows) }, input);
  const five = await run();
  assert.equal(five.status, "ok");
  assert.deepEqual(five.model.rows, [{ mes: "2020-01", saldo: 120 }]);
  rows.push({ mes: "2020-02", saldo: 10, pagadores: 4 });
  const mixed = await run();
  assert.equal(mixed.status, "ok");
  assert.deepEqual(mixed.rows, five.rows);
  assert.equal(mixed.model.rows, undefined);
  assert.equal(mixed.model.columns[1]!.sum, undefined);
});
