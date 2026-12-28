import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SaveStudentLedgerInput, StudentLedger } from "@lazuli/validators";
import { press, settle, type as write, waitFor } from "../support/trpc-dom.js";
import { closePage, openPage, panel, said } from "../support/student-finance-page.js";
import { OPEN, studentLedger } from "../support/student-ledger.js";

afterEach(closePage);

type Page = { sent: SaveStudentLedgerInput[]; ledger: () => StudentLedger };
/** A server that keeps what it is sent, starting with the enrollment at risk or not. */
async function openEnrollment(risk: boolean): Promise<Page> {
  let ledger = studentLedger(OPEN);
  ledger = { ...ledger, enrollments: ledger.enrollments.map((row) => ({ ...row, risk })) };
  const sent: SaveStudentLedgerInput[] = [];
  await openPage(() => ledger, {
    onWrite: (path, input) => {
      if (path !== "finance.saveStudentLedger") return { data: ledger };
      const values = input as SaveStudentLedgerInput;
      sent.push(values);
      const put = new Map(values.enrollments.put.map((row) => [row.id, row]));
      ledger = {
        ...ledger,
        version: `${ledger.version}+`,
        enrollments: ledger.enrollments.map((row) => put.get(row.id) ?? row),
      };
      return { data: ledger };
    },
  });
  await waitFor("the enrollment", () => /Encerrar/u.test(said(panel())));
  return { sent, ledger: () => ledger };
}

void test("a listed reason marks the enrollment, which then offers to take it off", async () => {
  const { sent, ledger } = await openEnrollment(false);
  const { id } = ledger().enrollments[0]!;
  await settle(() => press("Sinalizar risco de saída"));
  await settle(() => press("Financeiro"));
  await waitFor("the signal", () => /Em risco/u.test(said(panel())));
  assert.deepEqual(sent[0]!.risks, [{ enrollmentId: id, reason: "FINANCIAL" }]);
  assert.deepEqual(
    sent[0]!.enrollments.put.map(({ risk }) => risk),
    [true],
  );
  assert.deepEqual(sent[0]!.charges, { put: [], remove: [] });
  assert.match(sent[0]!.text, /: em risco$/u);
  assert.doesNotMatch(said(panel()), /Sinalizar risco/u);

  await settle(() => press("Tirar sinal de risco"));
  await waitFor("no signal", () => /Sinalizar risco/u.test(said(panel())));
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.enrollments.put[0]!.risk, false);
});

void test("another reason is sent once, in the words that were typed", async () => {
  const { sent, ledger } = await openEnrollment(false);
  await settle(() => press("Sinalizar risco de saída"));
  await settle(() => write("input[name=otherReason]", "Vai viajar"));
  await settle(() =>
    document
      .querySelector("input[name=otherReason]")!
      .closest("form")!
      .querySelector<HTMLElement>("[type=submit]")!
      .click(),
  );
  await waitFor("the signal", () => /Em risco/u.test(said(panel())));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.risks, [
    { enrollmentId: ledger().enrollments[0]!.id, reason: "OTHER", narrative: "Vai viajar" },
  ]);
});
