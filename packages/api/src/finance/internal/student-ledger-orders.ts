import type { Order, Prisma } from "@lazuli/db";
import type { LedgerCharge } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { linkOf, type ChargeLink } from "./student-ledger-registration.js";
import { moneyBRL, toDateOnly } from "./shared.js";

export const NO_LINK: ChargeLink = { contractId: null, registrationId: null };

const MAX_CENTS = 2_147_483_647;

/** One sale is one number on the books, however many installments it has. */
export function assertTotal(cents: number): void {
  if (cents > MAX_CENTS)
    throw badRequest(
      `A soma das parcelas passa do limite de ${moneyBRL(MAX_CENTS)} por cobrança. Diminua o valor ou lance em cobranças separadas.`,
    );
}

export function totalOf(charges: { cents: number }[]): number {
  const cents = charges.reduce((sum, row) => sum + row.cents, 0);
  assertTotal(cents);
  return cents;
}

/**
 * Where a new charge goes. Someone chosen to pay it who is not the contract's payer takes it out
 * of the contract and keeps it in the enrollment; what the contract itself agreed is not theirs.
 */
export async function linkForPayer(
  context: LedgerContext,
  { kind, enrollmentId }: Pick<LedgerCharge, "kind" | "enrollmentId">,
): Promise<ChargeLink> {
  if (!enrollmentId) return NO_LINK;
  const link = await linkOf(context, enrollmentId);
  if (!link.contractId || !context.payerId) return link;
  const contract = await context.database.contract.findUniqueOrThrow({
    where: { id: link.contractId },
    select: { payerId: true, registrationId: true, payer: { select: { name: true } } },
  });
  if (contract.payerId === context.payerId) return link;
  if (kind === "TUITION" || kind === "ENROLLMENT_FEE")
    throw badRequest(
      `Mensalidade e taxa desta matrícula são do pagador do contrato, ${contract.payer.name}. Para outra pessoa pagar, lance como “Avulsa”.`,
    );
  if (!contract.registrationId)
    throw badRequest(
      `Nesta matrícula quem paga é ${contract.payer.name}. Para outra pessoa pagar, lance sem matrícula.`,
    );
  return { contractId: null, registrationId: contract.registrationId };
}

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
  signedOrderArtifactId?: string | undefined;
  material?: Prisma.MaterialOrderCreateWithoutOrderInput;
};

/** An order of a contract has its payer and its student; any other names both. */
export async function createLedgerOrder(
  { database, actor, studentId }: LedgerContext,
  { link, payerId, material, commandId, signedOrderArtifactId, ...order }: NewOrder,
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
      ...(signedOrderArtifactId && { signedOrderArtifactId }),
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

type NewSale = { chargeIds: string[]; signedOrderArtifactId?: string | undefined };

/** The installments of one sale are of the same thing, and new in this save. */
export function salesByCharge(
  context: LedgerContext,
  created: LedgerCharge[],
): Map<string, NewSale> {
  const known = new Map(created.map((row) => [row.id, row]));
  const sold = new Set(context.books.flatMap(({ chargeIds }) => chargeIds));
  const sales = new Map<string, NewSale>();
  for (const sale of context.sales) {
    const rows = sale.chargeIds.flatMap((id) => known.get(id) ?? []);
    const alike = new Set(
      rows.map(({ kind, enrollmentId, description }) =>
        [kind, enrollmentId ?? "", description].join("|"),
      ),
    );
    if (alike.size !== 1 || rows.length < sale.chargeIds.length)
      throw badRequest(
        "As parcelas de uma venda são cobranças novas do mesmo tipo, com a mesma descrição e matrícula.",
      );
    if (sale.chargeIds.some((id) => sales.has(id) || sold.has(id)))
      throw badRequest(
        "A mesma parcela aparece em duas vendas. Atualize a página e tente de novo.",
      );
    for (const id of sale.chargeIds) sales.set(id, sale);
  }
  return sales;
}
