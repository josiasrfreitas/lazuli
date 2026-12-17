import type { FinanceInstallmentRow } from "@lazuli/validators";
import { installmentSnapshot, installmentDetails } from "../../finance/index.js";
import {
  dateFields,
  day,
  month,
  label,
  reference,
  person,
  quantity,
  flag,
  weekdayLabels,
  SourceError,
  type Source,
} from "./contract.js";
const money = quantity("reais");
const cents = 100;

// paidOn also exists for a partial payment or a reopened balance.
function settlementDate(item: FinanceInstallmentRow): string | null {
  return item.status === "PAID" ? (item.paidOn ?? null) : null;
}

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
    dia_semana: { ...label, unit: "weekday" },
    vencimento: day,
    parcela: reference,
    contrato: reference,
    pedido: reference,
    numero: quantity("ordinal"),
    tipo: label,
    pagador: person,
    aluno: person,
    beneficiarios: quantity("people"),
    original_reais: money,
    liquido_reais: money,
    desconto_reais: money,
    pago_reais: money,
    saldo_reais: money,
    situacao: label,
    dias_atraso: quantity("days"),
    quitacao: day,
    grupo: label,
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
      const regular = item.origin === "TUITION" ? "normal" : "outra";
      const open = item.collectibleBalanceCents > 0;
      return {
        ...dateFields(item.dueDate),
        dia_semana: weekdayLabels[new Date(item.dueDate).getUTCDay()] ?? null,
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
        grupo: extra.negotiated ? "acordo" : regular,
      };
    });
  },
};
