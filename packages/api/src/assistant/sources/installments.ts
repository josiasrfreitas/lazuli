import { weekdayOf } from "@lazuli/domain";
import { OrderKind } from "@lazuli/db/prisma";
import { financeInstallmentStatusSchema, type FinanceInstallmentRow } from "@lazuli/validators";
import { installmentSnapshot, installmentDetails } from "../../finance/index.js";
import {
  dateFields,
  day,
  month,
  category,
  reference,
  person,
  quantity,
  flag,
  weekdayLabels,
  weekdayNames,
  SourceError,
  type Source,
} from "./contract.js";
const money = quantity("reais");
const cents = 100;

// paidOn also exists for a partial payment or a reopened balance.
function settlementDate(item: FinanceInstallmentRow): string | null {
  return item.status === "PAID" ? (item.paidOn ?? null) : null;
}

function installmentGroup(origin: OrderKind, negotiated: boolean): string {
  if (negotiated) return "acordo";
  return origin === OrderKind.TUITION ? "normal" : "outra";
}
const groups = [
  ...new Set(
    Object.values(OrderKind).flatMap((origin) => [
      installmentGroup(origin, false),
      installmentGroup(origin, true),
    ]),
  ),
];

export const installments: Source = {
  key: "lista_parcelas",
  example: "tipo=TUITION",
  date: { column: "data", basis: "snapshot", meaning: "Vencimento da parcela. Saldo de hoje." },
  meaning:
    "Parcela por vencimento. Valor líquido após ajustes, desconto lançado e saldo cobrável. Aluno nulo se múltiplo.",
  paths: ["finance.installments"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    data: day,
    mes: month,
    dia_semana: { ...category(weekdayLabels), unit: "weekday" },
    vencimento: day,
    parcela: reference,
    contrato: reference,
    pedido: reference,
    numero: quantity("ordinal"),
    tipo: category(Object.values(OrderKind)),
    pagador: person,
    aluno: person,
    beneficiarios: quantity("people"),
    original_reais: money,
    liquido_reais: money,
    desconto_reais: money,
    pago_reais: money,
    saldo_reais: money,
    situacao: category(financeInstallmentStatusSchema.options),
    dias_atraso: quantity("days"),
    quitacao: day,
    grupo: category(groups),
    em_aberto: flag,
    vencida_em_aberto: flag,
  },
  async query({ tx, now, from, to, references }) {
    const rows = await installmentSnapshot(tx, { now, dueFrom: from, dueTo: to });
    if (!rows) throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate.");
    const details = await installmentDetails(
      tx,
      rows.map((item) => item.installmentId),
    );
    return rows.map((item) => {
      const extra = details.get(item.installmentId);
      if (!extra) throw new Error("Missing installment");
      const [only] = item.beneficiaries;
      const open = item.collectibleBalanceCents > 0;
      return {
        ...dateFields(item.dueDate),
        dia_semana: weekdayNames[weekdayOf(item.dueDate)],
        vencimento: item.dueDate,
        parcela: references.token(item.installmentId),
        contrato: extra.contractId ? references.token(extra.contractId) : null,
        pedido: references.token(item.orderId),
        numero: item.sequenceNumber,
        tipo: item.origin,
        pagador: references.token(item.payer.id),
        aluno: item.beneficiaries.length === 1 && only ? references.token(only.studentId) : null,
        beneficiarios: item.beneficiaries.length,
        original_reais: item.originalAmountCents / cents,
        liquido_reais: item.expectedAmountCents / cents,
        desconto_reais: extra.discountCents / cents,
        pago_reais: item.paidAmountCents / cents,
        saldo_reais: item.collectibleBalanceCents / cents,
        situacao: item.status,
        dias_atraso: open ? item.overdueDays : null,
        quitacao: settlementDate(item),
        em_aberto: open,
        vencida_em_aberto: open && item.overdueDays > 0,
        grupo: installmentGroup(item.origin, extra.negotiated),
      };
    });
  },
};
