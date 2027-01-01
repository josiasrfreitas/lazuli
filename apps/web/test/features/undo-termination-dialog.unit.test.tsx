import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { mount, press, settle, waitFor } from "../support/trpc-dom.js";

const { UndoTerminationDialog } =
  await import("../../src/features/students/profile/undo-termination-dialog.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const CONTRACT = "00000000-0000-4000-8000-000000000009";
const review = (terminationId: string, settlementCents: number): object => ({
  contractId: CONTRACT,
  terminationId,
  studentId: "00000000-0000-4000-8000-000000000008",
  studentName: "Aluno Exemplo",
  kind: "WITHDRAWAL",
  effectiveDate: "2026-02-15",
  reopened: { count: 0, cents: 0 },
  settlementCents,
  classes: [],
  archivedClasses: [],
  overCapacity: [],
  toRepublish: 0,
  studentStatus: null,
  blockers: [],
});
const words = (): string => document.querySelector("[role=dialog]")?.textContent ?? "";
const submit = (): void =>
  document.querySelector<HTMLFormElement>("#undo-termination")!.requestSubmit();

void test("the ending sent is the one on screen, and after a conflict the one checked again", async () => {
  const first = "00000000-0000-4000-8000-000000000001";
  const second = "00000000-0000-4000-8000-000000000002";
  let standing = first;
  const sent: object[] = [];
  let closed = false;
  unmount = await mount(
    <UndoTerminationDialog
      contractId={CONTRACT}
      kind="WITHDRAWAL"
      onClose={() => {
        closed = true;
      }}
    />,
    (path, input) => {
      if (path === "finance.reviewTerminationUndo")
        return { data: review(standing, standing === first ? 10_000 : 20_000) };
      const { terminationId } = input as { terminationId: string };
      sent.push(input!);
      return terminationId === standing
        ? { data: review(standing, 0) }
        : { refused: "Encerrado de novo", code: "CONFLICT" };
    },
  );
  await waitFor("the first review", () => /R\$\s100,00/u.test(words()));
  // Someone else undoes it and ends the contract again while this one is open.
  standing = second;
  await settle(submit);
  await waitFor("the refusal", () => words().includes("Encerrado de novo"));
  assert.equal(closed, false);
  await settle(() => press("Conferir de novo"));
  await waitFor("the second review", () => /R\$\s200,00/u.test(words()));
  await settle(submit);
  await waitFor("the dialog to close", () => closed);
  assert.deepEqual(sent, [
    { contractId: CONTRACT, terminationId: first, reason: "" },
    { contractId: CONTRACT, terminationId: second, reason: "" },
  ]);
});
