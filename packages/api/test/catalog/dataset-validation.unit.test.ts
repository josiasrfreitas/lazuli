import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { runDataset, type JsonValue, type CatalogResult } from "@lazuli/api";
import { staff, unreachableDatabase, type StaffRole } from "../support/catalog-probes.js";

const base = { dataset: "recebiveis", groupBy: ["pagador"], measures: ["saldo"] };
const status = { column: "situacao", operator: "eq", value: "PAID" };
const payer = { column: "pagador", operator: "eq", value: "00000000-0000-4000-8000-000000000001" };
const period = { from: "2025-01", to: "2025-12" };
const sort = { column: "saldo", direction: "asc" };
const refusal = { status: "invalid", message: "Consulta indisponível." };

async function rejected(input: JsonValue, role: StaffRole = "ADMIN"): Promise<CatalogResult> {
  const read = mock.fn((): never => assert.fail("Validation must precede the transaction"));
  const db = new Proxy(unreachableDatabase, { get: () => read });
  const result = await runDataset({ staffUser: staff(role), client: "chat", db }, input);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(result, refusal);
  return result;
}

type Cases = Record<string, (value: JsonValue) => JsonValue>;
const strings: Cases = {
  dataset: (value) => ({ ...base, dataset: value }),
  "groupBy[]": (value) => ({ ...base, groupBy: [value] }),
  "measures[]": (value) => ({ ...base, measures: [value] }),
  "period.from": (value) => ({ ...base, period: { ...period, from: value } }),
  "period.to": (value) => ({ ...base, period: { ...period, to: value } }),
  "sort.column": (value) => ({ ...base, sort: { ...sort, column: value } }),
  "sort.direction": (value) => ({ ...base, sort: { ...sort, direction: value } }),
};
for (const filter of [status, payer]) {
  for (const key of ["column", "operator", "value"]) {
    strings[`${filter.column}.${key}`] = (value) => ({
      ...base,
      filters: [{ ...filter, [key]: value }],
    });
  }
}
const longText = "a".repeat(100_000);
for (const [name, build] of Object.entries(strings)) {
  void it(`refuses wrong types and oversized text in ${name} before reading`, async () => {
    for (const value of [[], {}, 1, true, null, longText]) await rejected(build(value));
  });
}
const objects: Cases = {
  request: (value) => value,
  "filters[]": (value) => ({ ...base, filters: [value] }),
  period: (value) => ({ ...base, period: value }),
  sort: (value) => ({ ...base, sort: value }),
};
for (const [name, build] of Object.entries(objects)) {
  void it(`requires an object in ${name}`, async () => {
    for (const value of [[], 1, true, null, longText]) await rejected(build(value));
  });
}
for (const key of ["groupBy", "measures", "filters"]) {
  void it(`requires an array in ${key}`, async () => {
    for (const value of [{}, 1, true, null, longText]) await rejected({ ...base, [key]: value });
  });
}
for (const key of ["extra", "__proto__", "constructor", "prototype"]) {
  void it(`refuses the extra own key ${key} at each object level`, async () => {
    const extra = { [key]: true };
    for (const fields of [
      extra,
      { sort: { ...sort, ...extra } },
      { period: { ...period, ...extra } },
      { filters: [{ ...status, ...extra }] },
      { filters: [{ ...payer, ...extra }] },
    ])
      await rejected({ ...base, ...fields });
  });
}
void it("refuses repeated group, measure and filter keys", async () => {
  for (const fields of [
    { groupBy: ["mes", "mes"] },
    { measures: ["saldo", "saldo"] },
    { filters: [status, status] },
    { filters: [payer, payer] },
    { filters: [status, { ...status, value: "OVERDUE" }] },
  ])
    await rejected({ ...base, ...fields });
});
void it("requires a finite integer limit from one to 500", async () => {
  for (const limit of [[], {}, false, null, 0, -1, 1.5, 501, 1e9, Number.NaN, "10", longText])
    await rejected({ ...base, limit });
});
void it("rejects reversed, 37-month and out-of-calendar periods", async () => {
  for (const [from, to] of [
    ["2025-02", "2025-01"],
    ["2023-01", "2026-01"],
    ["2025-00", "2025-01"],
    ["2025-01", "2025-13"],
    ["1999-12", "2000-01"],
    ["2099-12", "2100-01"],
  ] as const)
    await rejected({ ...base, period: { from, to } });
});
void it("keeps the status vocabulary and payer UUID exact", async () => {
  await rejected({ ...base, filters: [{ ...status, value: "PＡID" }] });
  await rejected({ ...base, filters: [{ ...payer, value: payer.value.replace("0", "０") }] });
  for (const filter of [status, payer]) {
    for (const suffix of ["'", '"', ";", "--", "/*", "\\", "\n", "Ａ"])
      await rejected({ ...base, filters: [{ ...filter, value: filter.value + suffix }] });
  }
});
void it("returns identical refusals for unknown and restricted columns", async () => {
  const denied = await rejected({ ...base, measures: ["previsto"] }, "COORDINATOR");
  const missing = await rejected({ ...base, measures: ["ausente"] }, "COORDINATOR");
  assert.deepEqual(denied, missing);
});
