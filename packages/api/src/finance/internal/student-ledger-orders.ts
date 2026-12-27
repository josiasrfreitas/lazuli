import type { Order, Prisma } from "@lazuli/db";
import { badRequest } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import type { ChargeLink } from "./student-ledger-registration.js";
import { toDateOnly } from "./shared.js";

export const NO_LINK: ChargeLink = { contractId: null, registrationId: null };

function requiredPayer(payerId: string | undefined): string {
  if (!payerId) throw badRequest("Escolha quem paga a cobrança nova e salve de novo.");
  return payerId;
}

type NewOrder = Pick<Order, "kind"> & {
  description: string | null;
  link: ChargeLink;
  payerId: string | undefined;
  due: string;
  cents: number;
  /** The installments come right after; none is a book given for free. */
  count: number;
  /** Tells a charge posted on its own from the ones the contract brought. */
  commandId?: string;
  material?: Prisma.MaterialOrderCreateWithoutOrderInput;
};

/** An order of a contract has its payer and its student; any other names both. */
export async function createLedgerOrder(
  { database, actor, studentId }: LedgerContext,
  { link, payerId, material, commandId, ...order }: NewOrder,
): Promise<string> {
  const by = { createdById: actor.id, updatedById: actor.id };
  const due = toDateOnly(order.due);
  const { id } = await database.order.create({
    data: {
      kind: order.kind,
      description: order.description,
      ...(link.contractId
        ? { contract: { connect: { id: link.contractId } } }
        : {
            payer: { connect: { id: requiredPayer(payerId) } },
            ...(link.registrationId && {
              registration: { connect: { id: link.registrationId } },
            }),
            beneficiaries: { create: { studentId, ...by } },
          }),
      ...(commandId && { commandId, commandFingerprint: commandId }),
      ...(material && { material: { create: material } }),
      principalAmountCents: order.cents,
      startDate: due,
      firstDueDate: due,
      dueDay: due.getUTCDate(),
      installmentCount: order.count,
      createdBy: { connect: { id: actor.id } },
      updatedBy: { connect: { id: actor.id } },
    },
    select: { id: true },
  });
  return id;
}
