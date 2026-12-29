import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NOTHING_SETTLED, type Charge } from "@lazuli/domain/student-ledger";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, waitFor } from "../support/trpc-dom.js";
import {
  closePage,
  openPage,
  panel,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import { chargeId, paid, studentLedger, tuition } from "../support/student-ledger.js";

const { changeLines } = await import("../../src/features/students/finance/texts.js");
afterEach(closePage);
const text = (): string => said(panel());
const pick = (due: string): Promise<void> =>
  settle(() => rowOf(due)!.querySelector<HTMLElement>("[role=checkbox]")!.click());

/** One late, two ahead and one that already has part of its money. */
const partly = tuition(4, {
  due: "2026-12-10",
  receipts: [{ id: chargeId(74), on: "2026-12-10", cents: 10_000, method: "PIX" }],
  settled: { ...NOTHING_SETTLED },
});
const mixed = (): StudentLedger =>
  studentLedger([
    tuition(1, { due: "2026-11-26" }),
    partly,
    tuition(2, { due: "2027-01-11" }),
    tuition(3, { due: "2027-02-10" }),
  ]);

void test("already paid: the panel, the pencil and what is sent are the same money", async () => {
  const asked: SaveStudentLedgerInput[] = [];
  await openPage(mixed, {
    onWrite: (path, input) => {
      if (path === "finance.saveStudentLedger") asked.push(input as SaveStudentLedgerInput);
      return { data: mixed() };
    },
  });
  for (const due of ["26/11/2026", "10/12/2026", "11/01/2027", "10/02/2027"]) await pick(due);
  const each = (cents: string): void => {
    for (const due of ["26/11/2026", "11/01/2027", "10/02/2027"])
      assert.match(said(rowOf(due)), new RegExp(`R\\$ ${cents} em`, "u"));
    assert.match(said(rowOf("10/12/2026")), /R\$ 100,00 em/u);
  };
  assert.match(text(), /Entram 3 das 4 escolhidas.*Registrar R\$ 675,00 em 3 cobranças/u);
  assert.match(text(), /1 não muda: paga em parte/u);
  each("225,00");
  await settle(() => press("Sem desconto"));
  assert.match(text(), /Registrar R\$ 750,00 em 3 cobranças/u);
  each("250,00");
  await settle(() => press("Com desconto de R$\u00A075,00"));
  each("225,00");
  await settle(() => submit().click());
  await waitFor("the save", () => asked.length > 0);
  // The history says the days they were really recorded on, and not only the due dates.
  assert.match(
    asked[0]!.text.replaceAll("\u00A0", " "),
    /^3 cobranças marcadas como pagas: R\$ 675,00 de 26\/11\/2026 a 26\/12\/2026$/u,
  );
  const { put } = asked[0]!.charges;
  assert.deepEqual(
    put.map(({ id, receipts }) => [id, receipts.map(({ on, cents }) => [on, cents])]),
    [
      [chargeId(1), [["2026-11-26", 22_500]]],
      [chargeId(2), [["2026-12-26", 22_500]]],
      [chargeId(3), [["2026-12-26", 22_500]]],
    ],
  );
});

/** Where the credit comes from: more came in than it cost. */
const settledBefore = paid(9, { due: "2026-11-10" });
const overpaid: Charge = {
  ...settledBefore,
  receipts: settledBefore.receipts.map((row) => ({ ...row, cents: row.cents + 2000 })),
  settled: { ...settledBefore.settled!, excess: 2000 },
};
const line = async (discount: number | null, own: Charge["own"]): Promise<string> => {
  const base = studentLedger([
    tuition(2, {
      due: "2027-01-11",
      cents: 30_000,
      own,
      credits: [{ from: chargeId(9), cents: 2000 }],
    }),
    overpaid,
  ]);
  const [enrollment] = base.enrollments;
  const [rule] = enrollment!.rules;
  const rules = [{ ...rule!, terms: { ...rule!.terms, punctuality: null, discount } }];
  await openPage(() => ({ ...base, enrollments: [{ ...enrollment!, rules }] }));
  const said_ = said(rowOf("11/01/2027"));
  await closePage();
  return said_;
};

void test("the line takes off the discount in force, as the panel does, whoever agreed it", async () => {
  assert.match(
    await line(1000, {}),
    /300,00−10,00 desconto−20,00 créditoDesconto −10,00, Crédito de pagamento a mais −20,00/u,
  );
  assert.match(
    await line(null, { discount: 1500 }),
    /300,00−15,00 desc\. avulso−20,00 créditoDesconto avulso −15,00, Crédito de pagamento a mais −20,00/u,
  );
  // The one of the installment takes the place of the one in the contract.
  assert.match(
    await line(1000, { discount: 1500 }),
    /300,00−15,00 desc\. avulso−20,00 créditoDesconto avulso −15,00, Crédito de pagamento a mais −20,00/u,
  );
  assert.match(
    await line(1000, { discount: 0 }),
    /300,00−20,00 créditoCrédito de pagamento a mais −20,00/u,
  );
});

void test("what was let go of a charge paid in part is said beside it and in the history", async () => {
  const closed = { ...partly, settled: { ...NOTHING_SETTLED, forgiven: 15_000 } };
  await openPage(() => studentLedger([closed]));
  assert.match(said(rowOf("10/12/2026")), /−150,00 desc\. avulso.*Paga$/u);
  const lines = changeLines(
    {
      enrollments: [],
      charges: [{ id: partly.id, before: partly, after: closed }],
    } as object as Parameters<typeof changeLines>[0],
    studentLedger([closed]),
  );
  assert.deepEqual(
    lines.map(({ label, before, after }) => [/dispensado$/iu.test(label), before, after]),
    [[true, "R$\u00A00,00", "R$\u00A0150,00"]],
  );
});
