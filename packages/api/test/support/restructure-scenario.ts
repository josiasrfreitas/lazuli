import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCaller } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import type { ContractRestructurePreview, ManualCharges } from "@lazuli/validators";
import { finance, type FinanceModule } from "../../src/finance/index.js";
import { ADMIN, contextFor } from "./finance-test-support.js";
import { restructureFixture, scheduleFixture } from "./restructure-fixture.js";

export const now = new Date("2026-01-30T12:00:00Z");
export const reason = "Revisão solicitada pelo responsável";
const actorName = "Remanejamento";
/**
 * Only stops a test that hangs: no code of the application runs all of this in one transaction.
 * The longest scenario makes 12 thousand queries and took 25 s alone on a slow runner of CI.
 */
const SCENARIO_TIMEOUT_MS = 120_000;
type Operations = ContractRestructurePreview["operations"];
type Preview = Awaited<ReturnType<FinanceModule["previewContractRestructure"]>>;
export type Scene = {
  tx: TransactionClient;
  service: FinanceModule;
  contractId: string;
  orderId: string;
  payerId: string;
  ids: string[];
  preview: (operations: Operations, extendEndsOn?: string) => Promise<Preview>;
  confirm: (operations: Operations, extendEndsOn?: string) => Promise<Preview>;
  /** Confirms with the server's own description of the change. */
  edit: (operation: Operations[number]) => Promise<string>;
  undo: (restructureId: string) => Promise<string>;
  schedule: () => Promise<[number, string, number][]>;
};

/** Runs against a rolled-back contract whose tuition has exactly the given installments. */
export async function scenario(
  input: {
    lines: [string, number][];
    interestPct?: number;
    discountPct?: number;
    term?: [string, string];
  },
  work: (scene: Scene) => Promise<void>,
): Promise<void> {
  const sentinel = new Error("rollback");
  await assert.rejects(
    db.$transaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            id: randomUUID(),
            email: `${randomUUID()}@example.org`,
            name: actorName,
            role: "ADMIN",
            isEnabled: true,
          },
        });
        const fixture = await restructureFixture(tx);
        const ids = await scheduleFixture(tx, { ...fixture, ...input });
        const service = finance(tx, user.id);
        const { contractId, orderId, payerId } = fixture;
        const actor = { staffUserId: user.id, actorName, now };
        const values = (
          operations: Operations,
          extendEndsOn?: string,
        ): ContractRestructurePreview => ({
          contractId,
          operations,
          ...(extendEndsOn && { extendEndsOn }),
        });
        const preview: Scene["preview"] = (operations, extendEndsOn) =>
          service.previewContractRestructure({
            ...actor,
            values: values(operations, extendEndsOn),
          });
        await work({
          tx,
          service,
          contractId,
          orderId,
          payerId,
          ids,
          preview,
          confirm: async (operations, extendEndsOn) => {
            const plan = await preview(operations, extendEndsOn);
            await service.confirmContractRestructure({
              ...actor,
              values: {
                ...values(operations, extendEndsOn),
                version: plan.version,
                commandId: randomUUID(),
                reason,
              },
            });
            return plan;
          },
          edit: async (operation) => {
            const plan = await preview([operation]);
            const { restructureId } = await service.confirmContractRestructure({
              ...actor,
              values: { ...values([operation]), version: plan.version, commandId: randomUUID() },
            });
            return restructureId;
          },
          undo: async (restructureId) => {
            const result = await service.undoContractRestructure({
              ...actor,
              values: { contractId, restructureId, commandId: randomUUID() },
            });
            return result.restructureId;
          },
          schedule: async () => {
            const { rows } = await service.contractInstallments({ orderId, now });
            return rows.map((row) => [row.sequenceNumber, row.dueDate, row.expectedAmountCents]);
          },
        });
        throw sentinel;
      },
      { timeout: SCENARIO_TIMEOUT_MS },
    ),
    (error) => error === sentinel,
  );
}

export async function pay(
  scene: Scene,
  input: { id: string; date: string; cents: number },
): Promise<void> {
  await scene.tx.paymentEntry.create({
    data: {
      payerId: scene.payerId,
      date: new Date(input.date),
      method: "PIX",
      amountCents: input.cents,
      allocations: { create: { installmentId: input.id, amountCents: input.cents } },
    },
  });
}

/** Receives through the real payment flow, with its interest and discount; omits cents to settle. */
export async function receive(
  { service, payerId }: Scene,
  input: { id: string; date: string; cents?: number; charges?: ManualCharges },
): Promise<{ id: string; amountCents: number }> {
  const { id: installmentId, date, cents, charges } = input;
  const typed = charges ? { charges } : {};
  const [quoted] = await service.previewPayments(
    {
      date,
      items: [{ installmentId, ...(cents !== undefined && { amountCents: cents }), ...typed }],
    },
    now,
  );
  assert.ok(quoted?.line, quoted?.error ?? "Sem cotação");
  const { version, quote } = quoted.line;
  const amountCents = quote.receivedCents;
  const [payment] = await service.confirmPayments(
    {
      operationId: randomUUID(),
      date,
      method: "PIX",
      receipts: [
        {
          commandId: randomUUID(),
          payerId,
          amountCents,
          allocations: [{ installmentId, amountCents, version, ...typed }],
        },
      ],
    },
    now,
  );
  return { id: payment!.id, amountCents };
}

/** Cancels a whole payment the way staff do; what it posted stays on the installment. */
export async function giveBack(
  { tx, service }: Scene,
  payment: { id: string; amountCents: number },
): Promise<void> {
  const { id: paymentAllocationId } = await tx.paymentAllocation.findFirstOrThrow({
    where: { paymentEntryId: payment.id },
  });
  await service.reversePayment(
    {
      commandId: randomUUID(),
      paymentEntryId: payment.id,
      kind: "CANCELLATION",
      seenAvailableCents: payment.amountCents,
      allocations: [{ paymentAllocationId, amountCents: payment.amountCents }],
    },
    now,
  );
}

/** Open principal and charges as staff would read them on a later day. */
export async function owed(
  scene: Scene,
  input: { id: string; on: string },
): Promise<{ principal: number; charges: number }> {
  const later = new Date(`${input.on}T15:00:00Z`);
  const { rows } = await scene.service.contractRestructureSchedule(scene.contractId, later);
  const row = rows.find((line) => line.installmentId === input.id)!;
  return { principal: row.openPrincipalCents, charges: row.chargesCents };
}

export type Renewal = Awaited<
  ReturnType<ReturnType<typeof createCaller>["finance"]["renewalTerms"]>
>;
export async function renewal({ tx, contractId }: Scene): Promise<Renewal> {
  const caller = createCaller({ ...contextFor(ADMIN, now), db: tx as typeof tx & typeof db });
  return caller.finance.renewalTerms({ contractId });
}
