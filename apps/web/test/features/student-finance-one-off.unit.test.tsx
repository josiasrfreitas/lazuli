import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import { press, settle } from "../support/trpc-dom.js";
import {
  closePage,
  fill,
  openCharge,
  openPage,
  panel,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import { paid, studentLedger, tuition } from "../support/student-ledger.js";

afterEach(closePage);

void test("what did not come in may be a one-off discount, which always says why", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "15000");
  assert.match(said(panel()), /O que fazer com o que falta/u);
  assert.doesNotMatch(said(panel()), /Motivo do desconto/u);
  await settle(() => press("Desconto avulso"));
  assert.match(
    said(panel()),
    /A parcela fica paga, com desconto avulso de R\$ 75,00\. Falta o motivo do desconto\./u,
  );
  assert.equal(submit().disabled, true);
  await fill("Motivo do desconto", "Combinado com a família");
  assert.equal(submit().disabled, false);
  await settle(() => press("Deixar em aberto"));
  assert.doesNotMatch(said(panel()), /Motivo do desconto/u);
  assert.equal(submit().disabled, false);
});

void test("a discount typed on one charge asks why, and taking it off does not", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Mudar só nesta"));
  await fill("Desconto avulso", "3000");
  assert.match(said(panel()), /Falta o motivo do desconto\./u);
  assert.equal(submit().disabled, true);
  await fill("Motivo do desconto", "Indicação de aluno");
  assert.equal(submit().disabled, false);
  await fill("Desconto avulso", "0");
  assert.doesNotMatch(said(panel()), /Motivo do desconto/u);
});

void test("the reason stays in sight on the charge it was given to", async () => {
  const before = { ...tuition(1, { due: "2027-01-10" }), extended: null };
  const { receipts, settled } = paid(1, { due: "2027-01-10" });
  const after: Charge & { extended: null } = {
    ...before,
    receipts: receipts.map((receipt) => ({ ...receipt, cents: 15_000 })),
    settled: { ...settled!, forgiven: 10_000 },
  };
  await openPage(() =>
    studentLedger([after], {
      changes: [
        {
          id: "00000000-0000-4000-8000-0000000000c1",
          at: "2026-12-20T12:00:00.000Z",
          text: "Recebimento, com desconto avulso de R$ 100,00. Motivo: Combinado com a família",
          undone: false,
          newPayer: null,
          enrollments: [],
          charges: [{ id: before.id, before, after }],
          others: [],
        },
      ],
    }),
  );
  assert.match(said(rowOf("10/01/2027")), /Paga desconto avulso de R\$ 100,00/u);
  await openCharge("10/01/2027");
  assert.match(said(panel()), /Motivo do desconto: Combinado com a família/u);
});
