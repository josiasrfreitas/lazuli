import assert from "node:assert/strict";
import { it } from "node:test";
import { timesLabel } from "../../src/features/installments/payment/card-terms.js";

void it("describes the last card installment even while the count exceeds the cents", () => {
  assert.equal(timesLabel(1, 101), "À vista");
  assert.equal(timesLabel(3, 2).replaceAll("\u00a0", " "), "3× de R$ 0,00, a última de R$ 0,02");
});
