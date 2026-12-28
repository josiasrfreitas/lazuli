import assert from "node:assert/strict";
import { test } from "node:test";
import { manyInstallments } from "../src/index.js";

void test("says how many and until when only past ten years, whatever the number", () => {
  const firstDueDate = "2026-12-31";
  assert.equal(manyInstallments({ installmentCount: 120, firstDueDate }), null);
  assert.equal(
    manyInstallments({ installmentCount: 121, firstDueDate })?.lastDueDate,
    "2036-12-31",
  );
  const typo = manyInstallments({ installmentCount: 12_000, firstDueDate });
  assert.deepEqual([typo?.count, typo?.lastDueDate], ["12.000", "3026-11-30"]);
  assert.match(typo!.notice, /12\.000 parcelas, a última em 30\/11\/3026/);
});
