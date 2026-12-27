import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, waitFor, type Answer } from "../support/trpc-dom.js";
import {
  check,
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  rowOf,
  said,
  submit,
} from "../support/student-finance-page.js";
import { OPEN, TODAY, chargeId, paid, studentLedger, tuition } from "../support/student-ledger.js";

afterEach(closePage);

/** Writes what the page sent, as the server does, and remembers every request. */
function server(first: StudentLedger = studentLedger()) {
  const books = { now: first, sent: [] as SaveStudentLedgerInput[] };
  const answer: Answer = (_path, input) => {
    const values = input as SaveStudentLedgerInput;
    books.sent.push(values);
    const put = new Map(values.charges.put.map((row) => [row.id, row]));
    const charges = books.now.charges.map((row) => put.get(row.id) ?? row);
    books.now = { ...books.now, charges, version: `v${books.sent.length}` };
    return { data: books.now };
  };
  return { books, answer };
}
const landed = (due: string, words: RegExp): Promise<void> =>
  waitFor(String(words), () => words.test(said(rowOf(due))) && !submitBusy());
const submitBusy = (): boolean => panel()?.querySelector("[aria-busy=true]") !== null;
const typed = (label: string): string => fieldOf(label).value.replaceAll("\u00A0", " ");

void test("two clicks write one receipt, and the page moves on by itself", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await settle(() => {
    const form = panel() as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
  });
  await landed("11/01/2027", /225,00 em 26\/12\/2026.*Paga/u);
  await waitFor("the receipt", () => said(panel()).includes("Retirar recebimento"));
  assert.equal(books.sent.length, 1);
  const [charge] = books.sent[0]!.charges.put;
  assert.deepEqual(
    [books.sent[0]!.charges.put.length, charge?.receipts[0]?.cents, charge?.settled?.punctual],
    [1, 22_500, 2500],
  );
});

void test("a refusal says why and keeps what was typed", async () => {
  const onWrite: Answer = () => ({ refused: "O dia ainda não chegou." });
  await openPage(() => studentLedger(), { onWrite });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await waitFor("the reason", () => said(panel()).includes("O dia ainda não chegou."));
  assert.match(typed("Valor recebido"), /100,00/u);
  assert.equal(submit().disabled, false);
});

void test("a conflict shows the values of now and keeps what was typed", async () => {
  let now = studentLedger();
  const onWrite: Answer = () => {
    now = studentLedger([OPEN[0]!, tuition(2, "2027-01-11", { cents: 30_000 }), OPEN[2]!], {
      version: "two",
    });
    return { refused: "Mudou em outra tela.", code: "CONFLICT" };
  };
  await openPage(() => now, { onWrite });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "10000");
  await settle(() => submit().click());
  await waitFor("the value of now", () => said(rowOf("11/01/2027")).includes("300,00"));
  assert.match(said(panel()), /Mudou em outra tela/u);
  assert.match(typed("Valor recebido"), /100,00/u);
});

void test("a write without an answer goes again as the same one", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  const online = globalThis.fetch;
  const lost: string[] = [];
  globalThis.fetch = (_target, init) => {
    lost.push(typeof init?.body === "string" ? init.body : "");
    return Promise.reject(new TypeError("offline"));
  };
  await settle(() => submit().click());
  await waitFor("the failure", () => said(panel()).includes("Nada se perdeu"));
  globalThis.fetch = online;
  await settle(() => submit().click());
  await landed("11/01/2027", /Paga/u);
  assert.ok(lost[0]?.includes(books.sent[0]!.commandId));
});

void test("the surplus pays a charge of another student in the same payment", async () => {
  const other = tuition(70, "2026-12-30", { enrollmentId: null, cents: 8000, kind: "OTHER" });
  const { books, answer } = server();
  books.now.details.payer = { id: chargeId(80), name: "Responsável Inventada" };
  const row = {
    studentId: chargeId(81),
    studentName: "Irmão Inventado",
    version: "sibling",
    charge: other,
    enrollment: null,
    timeline: {
      nominalCents: 8000,
      terms: { dueDate: other.due, monthlyPct: 0, discountPct: 0 },
      payments: [],
      refunds: [],
      principalAdjustments: [],
      chargeAdjustments: [],
      postedInterest: [],
      suspensions: [],
      grantDates: [],
    },
  };
  await openPage(() => books.now, {
    onWrite: answer,
    answers: { "finance.payerOpenCharges": [row] },
  });
  await openCharge("11/01/2027");
  await fill("Valor recebido", "33000");
  await settle(() => press("Outra cobrança"));
  await check("Irmão Inventado");
  await settle(() => submit().click());
  await landed("11/01/2027", /Paga/u);
  const [sent] = books.sent;
  assert.deepEqual(
    sent?.others?.map(({ chargeId: id, version, receipt }) => [id, version, receipt.cents]),
    [[other.id, "sibling", 8000]],
  );
  const own = sent?.charges.put[0]?.receipts[0];
  assert.deepEqual([own?.cents, own?.on], [25_000, TODAY]);
  assert.deepEqual(sent?.payments?.[0]?.receiptIds, [own?.id, sent?.others?.[0]?.receipt.id]);
});

void test("a corrected receipt is still the same one", async () => {
  const first = studentLedger([...OPEN, paid(4, "2026-10-26")]);
  const { books, answer } = server(first);
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("26/10/2026");
  await settle(() => press("Corrigir valor ou data"));
  await fill("Dia em que entrou", "20/10/2026");
  await settle(() => submit().click());
  await landed("26/10/2026", /em 20\/10\/2026/u);
  const receipts = books.sent[0]!.charges.put[0]!.receipts;
  assert.deepEqual(
    receipts.map(({ id, on }) => [id, on]),
    [[first.charges.at(-1)!.receipts[0]!.id, "2026-10-20"]],
  );
});

void test("undoing waits for the server before the list changes", async () => {
  const after = paid(2, "2027-01-11");
  const first = studentLedger([OPEN[0]!, after, OPEN[2]!]);
  first.changes = [
    {
      id: chargeId(60),
      at: "2026-12-26T12:00:00.000Z",
      text: "Recebido: R$ 225,00",
      undone: false,
      enrollments: [],
      charges: [{ id: after.id, before: first.charges[0]!, after: first.charges[1]! }],
    },
  ];
  let now = first;
  const paths: string[] = [];
  const onWrite: Answer = (path) => {
    paths.push(path);
    now = studentLedger(OPEN, { version: "two" });
    return { data: now };
  };
  await openPage(() => now, { onWrite });
  await settle(() => press("Desfazer"));
  await waitFor("the open charge", () => !said(rowOf("11/01/2027")).includes("Paga"));
  assert.deepEqual(paths, ["finance.revertStudentLedger"]);
});

void test("a date that cannot be read or has not come is not saved", async () => {
  const { books, answer } = server();
  await openPage(() => books.now, { onWrite: answer });
  await openCharge("11/01/2027");
  await fill("Dia em que entrou", "15/01/2062");
  assert.match(said(panel()), /Essa data ainda não chegou/u);
  assert.equal(submit().disabled, true);
  await fill("Dia em que entrou", "31/02/2026");
  await settle(() =>
    fieldOf("Dia em que entrou").dispatchEvent(
      new window.FocusEvent("focusout", { bubbles: true }),
    ),
  );
  assert.equal(submit().disabled, true);
  assert.equal(typed("Dia em que entrou"), "31/02/2026");
  assert.equal(books.sent.length, 0);
});
