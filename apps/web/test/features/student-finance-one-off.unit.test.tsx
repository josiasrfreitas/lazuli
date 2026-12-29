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

void test("a charge still to be paid tells its own discount and why it has it", async () => {
  const before = { ...tuition(1, { due: "2027-01-10" }), extended: null };
  const after = { ...before, own: { discount: 3000 } };
  await openPage(() =>
    studentLedger([after, tuition(2, { due: "2027-02-10", own: { discount: 3000 } })], {
      changes: [
        {
          id: "00000000-0000-4000-8000-0000000000c2",
          at: "2026-12-20T12:00:00.000Z",
          text: "Mensalidade de 10/01/2027 mudou. Motivo: Indicação de aluno",
          undone: false,
          newPayer: null,
          enrollments: [],
          charges: [{ id: before.id, before, after }],
          others: [],
        },
      ],
    }),
  );
  await openCharge("10/01/2027");
  assert.match(
    said(panel()),
    /Desconto avulso de R\$ 30,00\. Motivo do desconto: Indicação de aluno/u,
  );
  await openCharge("10/02/2027");
  assert.match(said(panel()), /Desconto avulso de R\$ 30,00\. Sem motivo registrado\./u);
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
  assert.match(said(rowOf("10/01/2027")), /avulso.*Desconto avulso −100,00.*Paga$/u);
  await openCharge("10/01/2027");
  assert.match(said(panel()), /Motivo do desconto: Combinado com a família/u);
});
