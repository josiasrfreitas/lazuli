import assert from "node:assert/strict";
import { it } from "node:test";
import type { ContractMaterialInput } from "@lazuli/validators";
import { receivableAmounts } from "../../src/finance/internal/material-schedule.js";

void it("checks the amount before splitting automatic book receivables", () => {
  const line = { externalInstallments: 1 };
  const material: ContractMaterialInput = {
    stageIds: ["00000000-0000-4000-8000-000000000001"],
    category: "ADULT",
    payment: "INSTALLMENTS",
    installmentCount: 3,
    quoteVersion: "AGREED_PRICE",
    expectedTotalCents: 101,
    schedule: [line, line, line],
  };
  assert.deepEqual(receivableAmounts(material, 0), []);
  assert.throws(() => receivableAmounts(material, 2), /pelo menos um centavo/);
  assert.deepEqual(receivableAmounts(material, 101), [33, 33, 35]);
});
