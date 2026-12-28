import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import copyPt from "../../src/i18n/pt";
import { closePage, openPage, said } from "../support/student-finance-page.js";
import { ENROLLMENT, OPEN, studentLedger } from "../support/student-ledger.js";
import { mount, press, settle, waitFor } from "../support/trpc-dom.js";

const { RiskFlag } = await import("../../src/features/renewal-central/risk-flag.js");
const { CaseForm } = await import("../../src/features/class-formation/case-form.js");

const ID = "48900000-0000-4000-8000-000000000001";
const PERIOD = { id: ID, start: "2026-07-01", end: "2026-09-30" };
const NEXT = {
  id: "48900000-0000-4000-8000-000000000002",
  start: "2026-10-01",
  end: "2027-05-31",
};
const OLD = { ...PERIOD, reason: "FINANCIAL" as const, narrative: "" };
const FIRST = "Risco da matrícula de 01/07/2026 a 30/09/2026";
let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  await closePage();
});

const submit = (): void =>
  document.querySelector<HTMLFormElement>("#formation-case")!.requestSubmit();

type Sent = { risks?: string[] } | undefined;
const answer =
  (sent: Sent[]) =>
  (path: string, input: object | null): { data: null } => {
    if (path === "semesterOrganization.recordCase") sent.push(input ?? undefined);
    return { data: null };
  };

void it("says which class waits for a decision and leads to its contract", async () => {
  const stay = { id: ID, classId: ID, name: "Turma A", from: "2026-08-10", to: null };
  const contracts = [ENROLLMENT];
  await openPage(() =>
    studentLedger(OPEN, {
      unlinkedClasses: [stay],
      pending: [{ kind: "class", id: ID, reason: "CONTRACT_WITHOUT_DATES", contracts }],
    }),
  );
  const notice = document.querySelector(`[aria-label="${copyPt.ledgerPendingTitle}"]`)!;
  assert.match(said(notice), /Turma A: há um contrato sem datas/u);
  assert.match(said(notice), /Ver contrato/u);
});

void it("asks which period to take the signal off, and closes only that one", async () => {
  type Flagged = Parameters<typeof RiskFlag>[0]["person"];
  const sent: Sent[] = [];
  const person = { id: ID, version: 3, riskActive: true, risks: [OLD, NEXT] } as Flagged;
  unmount = await mount(<RiskFlag person={person} semesterId={ID} />, answer(sent));
  await settle(() => press(copyPt.renewalRemoveSignal));
  assert.equal(sent.length, 0);
  await settle(() => press(`${FIRST}: Financeiro`));
  assert.deepEqual(
    sent.map((input) => input?.risks),
    [[OLD.id]],
  );
});

void it("does not resolve one of several risks before somebody says which", async () => {
  const sent: Sent[] = [];
  unmount = await mount(
    <CaseForm
      description="Aluno Exemplo"
      hasRisk
      id={ID}
      initialKind="REVIEW"
      mode="intervention"
      onClose={() => {}}
      onSaved={() => Promise.resolve()}
      risks={[OLD, NEXT]}
      semesterId={ID}
      version={3}
    />,
    answer(sent),
  );
  await settle(() => press(copyPt.resolved));
  const box = document.querySelector("textarea")!;
  await settle(() => {
    const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!;
    value.set!.call(box, "A família confirmou.");
    box.dispatchEvent(new document.defaultView!.Event("input", { bubbles: true }));
  });
  await settle(submit);
  assert.equal(sent.length, 0);
  assert.ok(document.body.textContent.includes(copyPt.renewalChooseRisk));
  await settle(() => press(FIRST));
  await settle(submit);
  await waitFor("the request", () => sent.length > 0);
  assert.deepEqual(
    sent.map((input) => input?.risks),
    [[OLD.id]],
  );
});
