import {
  activeAllocation,
  allocationAmounts,
  paymentAmounts,
  receiptFields,
} from "../../finance/index.js";
import {
  dateLength,
  field,
  flag,
  label,
  limit,
  person,
  quantity,
  reference,
  type Source,
} from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { installments } from "./installments.js";
import { describedCharge } from "./labels.js";

export const paymentColumns = {
  pagamento: field("Pagamento", reference),
  pagador: field("Pagador", person),
  metodo: field("Método", label),
  valor_reais: field("Valor", quantity("reais")),
  estorno_reais: field("Estorno", quantity("reais")),
  comprovantes: field("Comprovantes do pagamento", quantity("count")),
};
export const payments: Source = {
  subject: "pagamentos por parcela",
  key: "lista_pagamentos",
  example: "metodo=PIX",
  meaning:
    "Alocação de pagamento por data de recebimento, valor líquido de estornos. Conte pagamentos distintos. Comprovantes por pagamento, repetidos nas parcelas. Devoluções corrigem o recebimento original nesta lista.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data original do pagamento, com estornos até hoje.",
  },
  paths: ["finance.installmentPayments"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    ...paymentColumns,
    parcela: field("Parcela", reference),
    contrato: field("Contrato", reference),
    tipo: installments.columns.tipo!,
    descricao: installments.columns.descricao!,
    original_reais: field("Valor original", quantity("reais")),
    estorno_integral: field("Estorno integral", flag),
  },
  async query(context) {
    const { tx, references, personIds } = context;
    const ids = personIds?.get("pagador");
    const rows = await tx.paymentAllocation.findMany({
      where: {
        ...activeAllocation,
        paymentEntry: {
          ...activeAllocation.paymentEntry,
          date: dateRange(context),
          ...(ids && { payerId: { in: [...ids] } }),
        },
      },
      select: {
        ...allocationAmounts,
        installmentId: true,
        paymentEntry: { select: receiptFields },
        installment: {
          select: { order: { select: { kind: true, contractId: true, description: true } } },
        },
      },
      take: limit + 1,
    });
    return complete(rows).map((row) => {
      const {
        paymentEntry: entry,
        installment: { order },
      } = row;
      const { available, reversed } = paymentAmounts(row);
      return {
        ...calendarDate(entry.date.toISOString().slice(0, dateLength)),
        pagamento: references.token(entry.id),
        pagador: references.token(entry.payerId),
        parcela: references.token(row.installmentId),
        contrato: order.contractId ? references.token(order.contractId) : null,
        tipo: order.kind,
        descricao: describedCharge(references, order.description),
        metodo: entry.method,
        original_reais: row.amountCents / cents,
        estorno_reais: reversed / cents,
        valor_reais: available / cents,
        estorno_integral: reversed > 0 && available === 0,
        comprovantes: entry._count.proofs,
      };
    });
  },
};
