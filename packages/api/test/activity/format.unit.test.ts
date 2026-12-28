import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ManualCharges, PaymentOperationInput } from "@lazuli/validators";
import { manualChargesDescription } from "../../src/activity/format.js";

function operation(charges: ManualCharges[]): PaymentOperationInput {
  return {
    operationId: "00000000-0000-4000-8000-000000000000",
    date: "2026-03-02",
    method: "PIX",
    receipts: [
      {
        commandId: "00000000-0000-4000-8000-000000000001",
        payerId: "00000000-0000-4000-8000-000000000002",
        amountCents: 1,
        allocations: charges.map((row, index) => ({
          installmentId: `00000000-0000-4000-8000-00000000001${index}`,
          amountCents: 1,
          version: "v",
          charges: row,
        })),
      },
    ],
  };
}

void describe("payment activity description", () => {
  void it("says when the punctuality discount was granted late and whether charges were forgiven", () => {
    assert.equal(
      manualChargesDescription(operation([{ lateFeeCents: 500, grantPunctualityDiscount: true }])),
      " Multa: R$\u00A05,00. Desconto de pontualidade concedido fora do prazo. Encargos mantidos.",
    );
    assert.equal(
      manualChargesDescription(
        operation([{ grantPunctualityDiscount: true, forgiveCharges: true }]),
      ),
      " Desconto de pontualidade concedido fora do prazo. Encargos perdoados.",
    );
    assert.equal(manualChargesDescription(operation([{}])), "");
  });

  void it("says when charges were forgiven without the discount and when interest was typed as zero", () => {
    assert.equal(
      manualChargesDescription(operation([{ forgiveCharges: true }])),
      " Encargos perdoados.",
    );
    assert.equal(
      manualChargesDescription(operation([{ interestCents: 0 }])),
      " Sem juros por escolha da equipe.",
    );
  });
});
