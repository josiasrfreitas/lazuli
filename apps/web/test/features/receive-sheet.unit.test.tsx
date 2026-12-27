import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { SaveStudentLedgerInput } from "@lazuli/validators";
import { mount, press, settle, waitFor } from "../support/trpc-dom.js";
import { chargeId, STUDENT, studentLedger } from "../support/student-ledger.js";

Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
const { ReceiveSheet } = await import("../../src/features/installments/receive-sheet.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});
const events: string[] = [];
const text = (): string =>
  (document.querySelector("[role=dialog]")?.textContent ?? "").replaceAll("\u00A0", " ");
const amount = (): string =>
  [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input")]
    .map(({ value }) => value.replaceAll("\u00A0", " "))
    .find((value) => value.startsWith("R$")) ?? "";

async function openSheet(
  id: string,
  onWrite?: (input: SaveStudentLedgerInput) => void,
): Promise<void> {
  events.length = 0;
  let ledger = studentLedger();
  unmount = await mount(
    <ReceiveSheet
      charge={{ id, studentId: STUDENT, studentName: "Aluna Inventada" }}
      focusAfter={() => null}
      onClose={() => events.push("closed")}
      onReceived={() => events.push("received")}
    />,
    (path, input) => {
      if (path === "finance.saveStudentLedger") {
        const values = input as SaveStudentLedgerInput;
        onWrite?.(values);
        const put = new Map(values.charges.put.map((row) => [row.id, row]));
        const charges = ledger.charges.map((row) => put.get(row.id) ?? row);
        ledger = { ...ledger, charges, version: "two" };
        return { data: ledger };
      }
      return { data: path === "finance.studentLedger" ? ledger : null };
    },
  );
}

void it("offers the charge as the student page does, late fee and interest included", async () => {
  const sent: SaveStudentLedgerInput[] = [];
  await openSheet(chargeId(1), (input) => sent.push(input));
  await waitFor("the panel", () => amount() !== "");
  // 250 agreed, 5 of late fee and 2.50 of interest for the month.
  assert.equal(amount(), "R$ 257,50");
  assert.match(text(), /Aluna Inventada/u);
  await settle(() =>
    document.querySelector<HTMLFormElement>("[role=dialog] form")?.requestSubmit(),
  );
  await waitFor("the receipt", () => events.includes("received"));
  assert.equal(sent[0]?.charges.put[0]?.receipts[0]?.cents, 25_750);
});

void it("closes from its own button, and says when the charge is gone", async () => {
  await openSheet(chargeId(1));
  await waitFor("the panel", () => amount() !== "");
  await settle(() => press("Fechar"));
  assert.deepEqual(events, ["closed"]);
  await unmount?.();
  await openSheet(chargeId(90));
  await waitFor("the reason", () => text().includes("não está mais"));
});
