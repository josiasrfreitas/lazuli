import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Charge } from "@lazuli/domain/student-ledger";
import { MAX_LEDGER_SENTENCE, type SaveStudentLedgerInput } from "@lazuli/validators";
import { press, settle, waitFor } from "../support/trpc-dom.js";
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

void test("what did not come in may be a one-off discount, which always has a title", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "15000");
  assert.match(said(panel()), /O que fazer com o que falta/u);
  assert.doesNotMatch(said(panel()), /Título do desconto/u);
  await settle(() => press("Desconto avulso"));
  assert.match(
    said(panel()),
    /A parcela fica paga, com desconto avulso de R\$ 75,00\. Falta o título do desconto\./u,
  );
  assert.equal(submit().disabled, true);
  await fill("Título do desconto", "ab");
  assert.equal(submit().disabled, true);
  await fill("Título do desconto", "Acerto com a família");
  assert.equal(submit().disabled, false);
  await settle(() => press("Deixar em aberto"));
  assert.doesNotMatch(said(panel()), /Título do desconto/u);
  assert.equal(submit().disabled, false);
});

void test("a long reason is saved whole, and the sentence of the history is cut to fit", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  const long = tuition(1, { due: "2027-01-11", kind: "OTHER", description: "d".repeat(120) });
  const reason = "m".repeat(300);
  await openPage(() => studentLedger([{ ...long, enrollmentId: null }]), {
    onWrite: (path, input) => {
      if (path === "finance.saveStudentLedger") sent.push(input as SaveStudentLedgerInput);
      return { data: studentLedger() };
    },
  });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "15000");
  await settle(() => press("Desconto avulso"));
  await fill("Título do desconto", "t".repeat(30));
  await fill("Motivo do desconto (opcional)", reason);
  await settle(() => submit().click());
  await waitFor("the save", () => sent.length > 0);
  assert.equal(sent[0]!.discountReason, reason);
  assert.equal(sent[0]!.text.length, MAX_LEDGER_SENTENCE);
  assert.match(sent[0]!.text, /\(t{30}\)\. Motivo: m+…$/u);
});

void test("a discount typed on one charge asks for a title beside it, and taking it off does not", async () => {
  await openPage(() => studentLedger());
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => press("Mudar só nesta"));
  await fill("Desconto avulso", "3000");
  assert.match(said(panel()), /Falta o título do desconto\./u);
  assert.equal(submit().disabled, true);
  assert.match(
    said(panel()),
    /Desconto avulso.*Título do desconto.*Motivo do desconto \(opcional\).*Zerar multa, juros e descontos/u,
  );
  await fill("Título do desconto", "Indicação de aluno");
  assert.match(said(rowOf("11/01/2027")), /Indicação de aluno/u);
  assert.equal(submit().disabled, false);
  await fill("Desconto avulso", "0");
  assert.doesNotMatch(said(panel()), /Título do desconto/u);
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
    /Desconto avulso de R\$ 30,00\. Registro do desconto: Mensalidade de 10\/01\/2027 mudou\. Motivo: Indicação de aluno/u,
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
  assert.match(
    said(panel()),
    /Registro do desconto: Recebimento, com desconto avulso de R\$ 100,00\. Motivo: Combinado com a família/u,
  );
});

void test("the title takes the place of the usual words, in the list and in the panel", async () => {
  const typed = { due: "2027-01-10", own: { discount: 3000 }, discountTitle: "Indicação de aluno" };
  const { receipts, settled } = paid(2, { due: "2026-12-10" });
  const forgiven: Charge = {
    ...tuition(2, { due: "2026-12-10" }),
    receipts: receipts.map((row) => ({ ...row, cents: 15_000, forgivenTitle: "Irmãos" })),
    settled: { ...settled!, forgiven: 7500 },
  };
  await openPage(() => studentLedger([forgiven, tuition(1, typed)]));
  assert.match(said(rowOf("10/01/2027")), /Indicação de aluno −30,00/u);
  assert.match(said(rowOf("10/12/2026")), /Irmãos −75,00/u);
  assert.doesNotMatch(said(rowOf("10/12/2026")), /avulso/u);
  await openCharge("10/01/2027");
  assert.match(said(panel()), /Desconto de R\$ 30,00: Indicação de aluno\./u);
  await openCharge("10/12/2026");
  assert.match(said(panel()), /Irmãos− R\$ 75,00/u);
});

void test("a discount from before titles is left as it is until it grows", async () => {
  await openPage(() => studentLedger([tuition(1, { due: "2027-01-10", own: { discount: 3000 } })]));
  await openCharge("10/01/2027", "Mudar a cobrança");
  assert.doesNotMatch(said(panel()), /Falta o título/u);
  await fill("Desconto avulso", "2000");
  assert.doesNotMatch(said(panel()), /Falta o título/u);
  assert.equal(submit().disabled, false);
  await fill("Desconto avulso", "4000");
  assert.match(said(panel()), /Falta o título do desconto\./u);
  assert.equal(submit().disabled, true);
});

/** With R$ 20,00 off agreed for the whole enrollment. */
function agreedLedger(charge: Charge): ReturnType<typeof studentLedger> {
  const base = studentLedger([charge]);
  const [enrollment] = base.enrollments;
  const [rule] = enrollment!.rules;
  const rules = [{ ...rule!, terms: { ...rule!.terms, discount: 2000 } }];
  return { ...base, enrollments: [{ ...enrollment!, rules }] };
}
const titleField = (): HTMLInputElement | undefined => {
  const label = [...document.querySelectorAll("label")].find((row) =>
    said(row).startsWith("Título do desconto"),
  );
  return label && document.querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`)!;
};

void test("below what was agreed, a named discount keeps its title in the form and in the list", async () => {
  const titled = { due: "2027-01-10", own: { discount: 3000 }, discountTitle: "Campanha" };
  await openPage(() => agreedLedger(tuition(1, titled)));
  await openCharge("10/01/2027", "Mudar a cobrança");
  await fill("Desconto fixo", "1000");
  assert.equal(titleField()?.value, "Campanha");
  assert.match(said(rowOf("10/01/2027")), /Campanha −10,00/u);
  await fill("Título do desconto", "");
  assert.equal(submit().disabled, true);
  await fill("Título do desconto", "Irmãos");
  assert.match(said(rowOf("10/01/2027")), /Irmãos −10,00/u);
  // The same as everybody's, or none at all, is no discount of this charge alone to be named.
  for (const none of ["2000", "0"]) {
    await fill("Desconto fixo", none);
    assert.equal(titleField(), undefined);
    assert.doesNotMatch(said(rowOf("10/01/2027")), /Irmãos|Campanha/u);
  }
});

void test("a title typed for a discount that did not stay is not shown nor kept", async () => {
  await openPage(() => agreedLedger(tuition(1, { due: "2027-01-10" })));
  await openCharge("10/01/2027", "Mudar a cobrança");
  await settle(() => press("Mudar só nesta"));
  await fill("Desconto fixo", "3000");
  await fill("Título do desconto", "Campanha");
  await fill("Desconto fixo", "1000");
  assert.equal(titleField(), undefined);
  assert.doesNotMatch(said(rowOf("10/01/2027")), /Campanha/u);
});

void test("the title of a paid charge can still be seen and changed", async () => {
  const { receipts, settled } = paid(1, { due: "2026-12-10" });
  const titled = { due: "2026-12-10", own: { discount: 3000 }, discountTitle: "Campanha" };
  const cents = 19_500;
  await openPage(() =>
    studentLedger([
      {
        ...tuition(1, titled),
        receipts: receipts.map((row) => ({ ...row, cents })),
        settled: settled!,
      },
    ]),
  );
  await openCharge("10/12/2026", "Mudar a cobrança");
  assert.equal(titleField()?.value, "Campanha");
  await fill("Título do desconto", "Irmãos");
  assert.equal(submit().disabled, false);
});

void test("a title that looks like a reason is not read as one", async () => {
  const before = { ...tuition(1, { due: "2027-01-10" }), extended: null };
  const after = { ...before, own: { discount: 3000 }, discountTitle: "Bolsa. Motivo: mérito" };
  const change = {
    id: "00000000-0000-4000-8000-0000000000c3",
    at: "2026-12-20T12:00:00.000Z",
    text: "Mensalidade de 10/01/2027 mudou, com desconto “Bolsa. Motivo: mérito”",
    undone: false,
    newPayer: null,
    enrollments: [],
    charges: [{ id: before.id, before, after }],
    others: [],
  };
  await openPage(() => studentLedger([after], { changes: [change] }));
  await openCharge("10/01/2027");
  assert.doesNotMatch(said(panel()), /Motivo do desconto: /u);
  await closePage();
  const discountReason = "Boas notas. Motivo: prova";
  await openPage(() => studentLedger([after], { changes: [{ ...change, discountReason }] }));
  await openCharge("10/01/2027");
  assert.match(said(panel()), /Motivo do desconto: Boas notas\. Motivo: prova/u);
});

void test("the reason of a discount that left is not told as the one of what stayed", async () => {
  const start = { ...tuition(1, { due: "2027-01-10" }), extended: null };
  const fixed = { ...start, own: { discount: 3000 }, discountTitle: "Campanha" };
  const { receipts, settled } = paid(1, { due: "2027-01-10" });
  const let10 = {
    ...fixed,
    receipts: receipts.map((row) => ({ ...row, cents: 18_500, forgivenTitle: "Irmãos" })),
    settled: { ...settled!, forgiven: 1000 },
  };
  type Step = [before: typeof start, after: typeof start, discountReason?: string];
  const steps: Step[] = [
    [start, fixed, "Veio da campanha"],
    [fixed, let10, "Acerto do recibo"],
    [let10, fixed],
  ];
  const changes = steps.map(([before, after, discountReason], index) => ({
    id: `00000000-0000-4000-8000-0000000000d${index}`,
    at: `2026-12-2${index}T12:00:00.000Z`,
    text: "Mudança",
    undone: false,
    newPayer: null,
    enrollments: [],
    charges: [{ id: start.id, before, after }],
    others: [],
    ...(discountReason && { discountReason }),
  }));
  await openPage(() => studentLedger([fixed], { changes }));
  await openCharge("10/01/2027");
  assert.match(said(panel()), /Motivo do desconto: Veio da campanha/u);
  assert.doesNotMatch(said(panel()), /Acerto do recibo/u);
});
