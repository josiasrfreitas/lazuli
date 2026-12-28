import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { StudentLedger } from "@lazuli/validators";
import { press, settle, type as write, waitFor, type Answer } from "../support/trpc-dom.js";
import { calls, closePage, openPage, panel, said } from "../support/student-finance-page.js";
import { ENROLLMENT, chargeId, studentLedger } from "../support/student-ledger.js";

afterEach(closePage);

type Contract = StudentLedger["details"]["contracts"][string];
const [EARLIER, OLD_CONTRACT] = [chargeId(51), chargeId(52)];
const agreed = (patch: Partial<Contract> = {}): Contract => ({
  payer: { id: chargeId(60), name: "Pagadora Inventada" },
  signedOn: null,
  signatureVersion: 0,
  signedPlan: null,
  scholarshipPct: 0,
  scholarshipAgreement: null,
  ...patch,
});
/** Two enrollments, each with its contract; signing answers as the server does. */
function school(
  now: Contract,
  before: Contract = agreed(),
): { sent: object[]; read: () => StudentLedger; onWrite: Answer } {
  const ledger = studentLedger();
  const [current] = ledger.enrollments;
  const earlier = {
    ...current!,
    id: EARLIER,
    contractId: OLD_CONTRACT,
    start: "2025-08-10",
    end: "2026-07-10",
  };
  const contracts = { [ENROLLMENT]: now, [EARLIER]: before };
  const sent: object[] = [];
  const onWrite: Answer = (_path, input) => {
    const { contractId, signedOn, version } = input as {
      contractId: string;
      signedOn: string | null;
      version: number;
    };
    sent.push({ contractId, signedOn, version });
    const id = contractId === OLD_CONTRACT ? EARLIER : ENROLLMENT;
    contracts[id] = { ...contracts[id]!, signedOn, signatureVersion: version + 1 };
    return { data: { version: version + 1, state: signedOn ? "signed" : "unknown" } };
  };
  const read = (): StudentLedger => ({
    ...ledger,
    enrollments: [earlier, current!],
    details: { ...ledger.details, contracts: { ...contracts } },
  });
  return { sent, read, onWrite };
}
const text = (): string => said(panel());
const earlierOne = (): Promise<void> =>
  settle(() =>
    [...document.querySelectorAll("tbody button")]
      .find((item) => said(item).startsWith("Matrícula 2025.2 e 2026.1"))!
      .dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true })),
  );
const sign = async (day: string): Promise<void> => {
  await settle(() => press("Registrar assinatura"));
  await settle(() => write("input[name=signedOn]", day));
  await settle(() =>
    document.querySelector<HTMLInputElement>("[name=signedOn]")!.form!.requestSubmit(),
  );
};

void test("a signature is recorded and taken back in the enrollment, with its day", async () => {
  const { sent, read, onWrite } = school(agreed());
  await openPage(read, { onWrite });
  assert.match(text(), /Sem assinatura\s*Registrar/u);
  await sign("10/08/2026");
  await waitFor("the signature", () => /Assinatura\s*10\/08\/2026/u.test(text()));
  assert.ok(calls.filter((path) => path === "finance.studentLedger").length > 1);
  await settle(() => press("Desfazer assinatura"));
  await waitFor("it gone", () => text().includes("Sem assinatura"));
  assert.deepEqual(sent, [
    { contractId: ENROLLMENT, signedOn: "2026-08-10", version: 0 },
    { contractId: ENROLLMENT, signedOn: null, version: 1 },
  ]);
});

void test("each enrollment signs its own contract", async () => {
  const { sent, read, onWrite } = school(agreed({ signedOn: "2026-08-10", signatureVersion: 1 }));
  await openPage(read, { onWrite });
  assert.match(text(), /Assinatura\s*10\/08\/2026/u);
  await earlierOne();
  assert.match(text(), /Sem assinatura/u);
  await sign("11/08/2025");
  await waitFor("the signature", () => /Assinatura\s*11\/08\/2025/u.test(text()));
  assert.deepEqual(sent, [{ contractId: OLD_CONTRACT, signedOn: "2025-08-11", version: 0 }]);
});

void test("a day ahead is refused beside the field, and changes after signing are said", async () => {
  const signedPlan = { count: 12, totalCents: 300_000, endsOn: "2027-08-10" };
  const { sent, read, onWrite } = school(
    agreed(),
    agreed({ signedOn: "2025-08-11", signatureVersion: 1, signedPlan }),
  );
  await openPage(read, { onWrite });
  await sign("10/08/2099");
  assert.match(said(document.body), /A data não pode ser futura/u);
  assert.deepEqual(sent, []);
  await earlierOne();
  assert.match(text(), /Assinatura\s*11\/08\/2025[^]*Com mudanças depois da assinatura/u);
  assert.match(text(), /O que foi assinado: 12 parcelas/u);
});
