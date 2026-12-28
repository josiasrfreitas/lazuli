import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Answer } from "../support/trpc-dom.js";
import { settle, type as write, waitFor } from "../support/trpc-dom.js";
import {
  closePage,
  fieldOf,
  fill,
  openCharge,
  openPage,
  panel,
  said,
  submit,
} from "../support/student-finance-page.js";
import { studentLedger } from "../support/student-ledger.js";

const { claimTypedDrafts, typedDraft } = await import("../../src/lib/typed-drafts.js");
const { announceAccount, onOtherAccount } = await import("../../src/lib/tab-account.js");
const { notePendingWrite, readPendingWrite } =
  await import("../../src/features/students/finance/pending-write.js");

afterEach(closePage);

const amount = (): string => said(submit()).trim();
const DAY = "Dia em que entrou";
const day = (): HTMLInputElement => fieldOf(DAY);
const typeDay = (text: string): Promise<void> => settle(() => write(`[id="${day().id}"]`, text));

/** The page, counting what it tried to write. */
async function openReceipt(): Promise<{ sent: string[] }> {
  const sent: string[] = [];
  const onWrite: Answer = (path) => {
    sent.push(path);
    return { refused: "Recusado pelo teste." };
  };
  await openPage(() => studentLedger(), { onWrite });
  await openCharge("11/01/2027");
  return { sent };
}
const send = (): Promise<void> => settle(() => (panel() as HTMLFormElement).requestSubmit());

for (const before of ["20/12/2026", "01/01/1926", "20/12/2030"])
  for (const text of ["31/04/2026", "31/04", "2", ""])
    for (const leave of ["nothing", "Tab", "Enter"])
      void test(`${before}, then "${text}" and ${leave}: nothing is written`, async () => {
        const { sent } = await openReceipt();
        await settle(() => day().focus());
        await typeDay(before);
        await settle(() => day().blur());
        await settle(() => day().focus());
        await typeDay(text);
        if (leave === "Tab") await settle(() => day().blur());
        if (leave === "Enter")
          await settle(() => {
            day().dispatchEvent(
              new globalThis.window.KeyboardEvent("keydown", {
                key: "Enter",
                bubbles: true,
                cancelable: true,
              }),
            );
          });
        await send();
        await settle(() => submit().click());
        assert.deepEqual(sent, []);
        // Corrected, it is written again.
        await settle(() => day().focus());
        await typeDay("21/12/2026");
        await send();
        await waitFor("the write", () => sent.length === 1);
      });

void test("a date filled without focus never leaves the one from before behind it", async () => {
  const { sent } = await openReceipt();
  await typeDay("01/01/1926");
  await typeDay("31/04/2026");
  assert.match(said(panel()), /dia 31/u);
  assert.equal(submit().disabled, true);
  await settle(() => submit().click());
  await send();
  assert.deepEqual(sent, []);
  await typeDay("21/12/2026");
  await settle(() => submit().click());
  await waitFor("the write", () => sent.length === 1);
});

void test("a date to be read holds the other forms too", async () => {
  const sent: string[] = [];
  const onWrite: Answer = (path) => {
    sent.push(path);
    return { refused: "Recusado pelo teste." };
  };
  await openPage(() => studentLedger(), { onWrite });
  await openCharge("11/01/2027", "Mudar a cobrança");
  await settle(() => fieldOf("Vencimento").focus());
  await fill("Vencimento", "20/01/2027");
  await fill("Novo vencimento", "31/04/2027");
  await send();
  assert.deepEqual(sent, []);
});

void test("what one person typed is erased when another one enters", async () => {
  claimTypedDrafts("person-a");
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  await fill("Valor recebido", "2500");
  notePendingWrite({ studentId: "s", commandId: "c", text: "t" });
  const kept = Object.keys(sessionStorage).filter((key) => key.startsWith("lazuli:typed:"));
  assert.equal(kept.length, 2);
  claimTypedDrafts("person-a");
  assert.equal(
    Object.keys(sessionStorage).filter((key) => key.startsWith("lazuli:typed:")).length,
    2,
  );
  claimTypedDrafts("person-b");
  assert.deepEqual(
    Object.keys(sessionStorage).filter((key) => key.startsWith("lazuli:typed:")),
    [],
  );
  assert.equal(readPendingWrite("s"), null);
  assert.equal(typedDraft("s", "receive:x"), null);
  await closePage();
  await openPage(() => studentLedger());
  await openCharge("11/01/2027");
  assert.doesNotMatch(amount(), /R\$ 25,00/u);
});

const tell = (newValue: string): void => {
  globalThis.window.dispatchEvent(
    new globalThis.window.StorageEvent("storage", { key: "lazuli:account", newValue }),
  );
};

void test("a tab already open hears that another person signed in", () => {
  let left = 0;
  const stop = onOtherAccount("person-a", () => left++);
  announceAccount("person-b");
  tell("person-a");
  assert.equal(left, 0);
  tell("person-b");
  assert.equal(left, 1);
  stop();
  tell("person-b");
  assert.equal(left, 1);
});
