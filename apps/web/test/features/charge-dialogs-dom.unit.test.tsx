import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
  contractEnrollmentFeeInputSchema,
  financeUpdateOrderInputSchema,
  type FinanceInstallmentRow,
} from "@lazuli/validators";
import { control, mount, press, settle, type, waitFor, type Answer } from "../support/trpc-dom.js";

const { EditChargeDialog } =
  await import("../../src/features/students/profile/edit-charge-dialog.js");
const { RemoveChargeDialog } =
  await import("../../src/features/students/profile/remove-charge-dialog.js");

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
});

const id = (value: number): string => `00000000-0000-4000-8000-00000000000${value}`;
const student = { studentId: id(1), fullName: "Ana Lima Prado" };
const fee: FinanceInstallmentRow = {
  installmentId: id(2),
  orderId: id(3),
  origin: "ENROLLMENT_FEE",
  sequenceNumber: 1,
  scheduleTotal: 1,
  dueDate: "2026-08-10",
  suspendedUntil: null,
  payer: { id: id(4), name: "Lia Prado" },
  beneficiaries: [student],
  originalAmountCents: 15_000,
  expectedAmountCents: 15_000,
  onTimeAmountCents: null,
  paidAmountCents: 0,
  collectibleBalanceCents: 15_000,
  status: "UPCOMING",
  overdueDays: 0,
  chargeSource: "CONTRACT",
};
const FEE = { kind: "fee", contractId: id(5) } as const;
const REFUSED = "Alguém alterou esta cobrança.";

/** Refuses everything sent, so the dialog stays open for another try. */
function refusing(sent: { path: string; input: object | null }[]): Answer {
  return (path, input) => {
    sent.push({ path, input });
    return { refused: REFUSED, code: "CONFLICT" };
  };
}

void it("changes a fee with what was seen, and a retry keeps its identity until a value changes", async () => {
  const sent: { path: string; input: object | null }[] = [];
  unmount = await mount(
    <EditChargeDialog
      studentId={id(1)}
      row={fee}
      name="Taxa"
      edit={FEE}
      today="2026-08-01"
      onClose={() => {}}
    />,
    refusing(sent),
  );
  const save = async (count: number): Promise<void> => {
    await settle(() => press("Salvar"));
    await waitFor("the request", () => sent.length === count);
    await waitFor("the answer", () => !control("Salvar").hasAttribute("disabled"));
  };
  await save(1);
  await save(2);
  await settle(() => type("#charge-amount", "200,00"));
  await save(3);
  assert.deepEqual(
    sent.map((call) => call.path),
    Array.from({ length: 3 }, () => "finance.setContractEnrollmentFee"),
  );
  const inputs = sent.map((call) => contractEnrollmentFeeInputSchema.parse(call.input));
  const seen = { amountCents: 15_000, dueDate: "2026-08-10" };
  assert.deepEqual(
    inputs.map((input) => [input.fee?.amountCents, input.seen]),
    [
      [15_000, seen],
      [15_000, seen],
      [20_000, seen],
    ],
  );
  assert.equal(inputs[0]!.commandId, inputs[1]!.commandId);
  assert.notEqual(inputs[1]!.commandId, inputs[2]!.commandId);
});

void it("tells which student an ad hoc charge was seen with", async () => {
  const sent: { path: string; input: object | null }[] = [];
  unmount = await mount(
    <EditChargeDialog
      studentId={id(1)}
      row={{ ...fee, origin: "OTHER", chargeSource: "STANDALONE", description: "Prova" }}
      name="Prova"
      edit={{ kind: "order" }}
      today="2026-08-01"
      onClose={() => {}}
    />,
    refusing(sent),
  );
  await settle(() => press("Salvar"));
  await waitFor("the request", () => sent.length === 1);
  assert.deepEqual(financeUpdateOrderInputSchema.parse(sent[0]!.input).seen, {
    kind: "OTHER",
    beneficiaryStudentId: id(1),
    principalAmountCents: 15_000,
    installmentCount: 1,
    firstDueDate: "2026-08-10",
    description: "Prova",
  });
});

void it("removes a fee with its reason and what was seen", async () => {
  const sent: { path: string; input: object | null }[] = [];
  unmount = await mount(
    <RemoveChargeDialog row={fee} name="Taxa" removal={FEE} onClose={() => {}} />,
    refusing(sent),
  );
  await settle(() => type("#remove-charge-reason", "Lançada por engano"));
  await settle(() => press("Excluir"));
  const { commandId: _commandId, ...input } = contractEnrollmentFeeInputSchema.parse(
    sent[0]!.input,
  );
  assert.deepEqual(input, {
    contractId: id(5),
    fee: null,
    seen: { amountCents: 15_000, dueDate: "2026-08-10" },
    reason: "Lançada por engano",
  });
});
