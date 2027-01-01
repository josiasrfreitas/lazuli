import assert from "node:assert/strict";
import { it } from "node:test";
import { splitPrincipal } from "../src/installment-amounts.js";

void it("keeps every spare cent in the last installment", () => {
  assert.deepEqual(splitPrincipal(100, 3), [33, 33, 34]);
  assert.deepEqual(splitPrincipal(101, 3), [33, 33, 35]);
  assert.deepEqual(splitPrincipal(101, 1), [101]);
  for (const count of [1, 2, 3, 100, 101]) {
    const amounts = splitPrincipal(101, count);
    assert.equal(amounts.length, count);
    assert.equal(
      amounts.reduce((sum, amount) => sum + amount, 0),
      101,
    );
  }
});
