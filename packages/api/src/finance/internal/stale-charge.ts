import type { TRPCError } from "@trpc/server";
import { badRequest } from "../../trpc/errors.js";
import type { SettlementItem } from "./settlement-data.js";
import type { FinanceDatabase } from "./shared.js";

const ORIGIN_LABELS = {
  TUITION: "Mensalidade",
  ENROLLMENT_FEE: "Taxa de matrícula",
  MATERIAL: "Material",
  OTHER: "Outro",
} as const;

const CENTS_PER_UNIT = 100;
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const TIME_ZONE = "America/Sao_Paulo";
const day = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const time = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: TIME_ZONE });

type ChargeDatabase = Pick<FinanceDatabase, "order" | "paymentEntry">;

function chargeLabel(item: SettlementItem, total: number): string {
  const position = total > 1 ? `${item.sequenceNumber}/${total}` : "";
  return item.order.material
    ? [item.order.material.name, position].filter(Boolean).join(" · ")
    : [ORIGIN_LABELS[item.order.kind], position].filter(Boolean).join(" ");
}

/** The charge in the words of the payment form: "Mensalidade 4/12 de Ana Lima". */
export async function chargeName(database: ChargeDatabase, item: SettlementItem): Promise<string> {
  const order = await database.order.findUnique({
    where: { id: item.orderId },
    select: {
      _count: { select: { installments: { where: { deletedAt: null } } } },
      payer: { select: { name: true } },
      contract: { select: { student: { select: { fullName: true } } } },
      beneficiaries: {
        where: { deletedAt: null },
        orderBy: { student: { fullName: "asc" } },
        select: { student: { select: { fullName: true } } },
      },
    },
  });
  const label = chargeLabel(item, order?._count.installments ?? 0);
  if (!order) return label;
  const students = [...order.beneficiaries, order.contract].flatMap((owner) =>
    owner ? [owner.student.fullName] : [],
  );
  const names = [...new Set(students)].join(", ") || order.payer?.name;
  return names ? `${label} de ${names}` : label;
}

/**
 * Why the preview no longer holds. Names the colleague's payment only when it is the latest thing
 * that happened to the charge; anything newer means the payment is not what changed.
 */
export async function staleCharge(
  database: ChargeDatabase,
  item: SettlementItem,
): Promise<TRPCError> {
  const charge = await chargeName(database, item);
  const payment = latestPayment(item);
  if (!payment || lastOtherChange(item) > payment.at.getTime())
    return badRequest(`${charge} mudou depois da prévia. Atualize a prévia e confira novamente.`);
  const entry = await database.paymentEntry.findUnique({
    where: { id: payment.entryId },
    select: { createdBy: { select: { name: true } } },
  });
  const amount = money.format(payment.amountCents / CENTS_PER_UNIT);
  const when = `${day.format(payment.at)} às ${time.format(payment.at)}`;
  const author = entry?.createdBy?.name;
  const what = author
    ? `${author} já registrou ${amount} em ${when}`
    : `já foram registrados ${amount} em ${when}`;
  return badRequest(`${charge}: ${what}. Atualize a prévia e confira antes de continuar.`);
}

function latestPayment(
  item: SettlementItem,
): { entryId: string; at: Date; amountCents: number } | undefined {
  return item.allocations
    .map((row) => ({
      entryId: row.paymentEntryId,
      at: row.paymentEntry.createdAt,
      amountCents: row.amountCents,
    }))
    .toSorted((left, right) => right.at.getTime() - left.at.getTime())[0];
}

function lastOtherChange(item: SettlementItem): number {
  const { order } = item;
  const dates = [
    item.updatedAt,
    order.updatedAt,
    order.contract?.updatedAt,
    ...item.agreements.map((row) => row.createdAt),
    ...item.adjustments.map((row) => row.createdAt),
    ...item.allocations.flatMap((row) => row.reversals.map((line) => line.reversal.createdAt)),
  ];
  return Math.max(...dates.map((date) => date?.getTime() ?? 0));
}
