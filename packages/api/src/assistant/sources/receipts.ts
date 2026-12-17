import { schoolReceiptCents } from "@lazuli/domain";
import { paymentAmounts, receiptFields, studentPaymentWhere } from "../../finance/index.js";
import { dateLength, field, limit, quantity, type Source } from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { paymentColumns } from "./payments.js";

export const receipts: Source = {
  subject: "recebimentos por lançamento",
  key: "lista_recebimentos",
  example: "metodo=PIX",
  meaning:
    "Um lançamento por recebimento na data original. A taxa do pagador é adicional ao valor nominal. Líquido da escola não confirma repasse bancário.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data do lançamento, com estornos até hoje.",
  },
  paths: ["finance.studentPayments"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    ...paymentColumns,
    taxa_escola_reais: field("Taxa da escola", quantity("reais")),
    taxa_pagador_reais: field("Taxa do pagador", quantity("reais")),
    liquido_antes_estornos_reais: field("Líquido antes dos estornos", quantity("reais")),
    liquido_apos_estornos_reais: field("Líquido após estornos e devoluções", quantity("reais")),
  },
  async query(context) {
    const { tx, references, personIds } = context;
    const ids = personIds?.get("pagador");
    const rows = await tx.paymentEntry.findMany({
      where: {
        ...studentPaymentWhere(),
        date: dateRange(context),
        ...(ids && { payerId: { in: [...ids] } }),
      },
      select: {
        ...receiptFields,
        amountCents: true,
        cardFeeCents: true,
        cardFeeBearer: true,
        reversals: { where: { deletedAt: null }, select: { amountCents: true } },
      },
      take: limit + 1,
    });
    return complete(rows).map((row) => {
      const net = schoolReceiptCents(row);
      const { reversed } = paymentAmounts(row);
      return {
        ...calendarDate(row.date.toISOString().slice(0, dateLength)),
        pagamento: references.token(row.id),
        pagador: references.token(row.payerId),
        metodo: row.method,
        valor_reais: row.amountCents / cents,
        taxa_escola_reais: (row.amountCents - net) / cents,
        taxa_pagador_reais: row.cardFeeBearer === "STUDENT" ? row.cardFeeCents / cents : 0,
        liquido_antes_estornos_reais: net / cents,
        liquido_apos_estornos_reais: (net - reversed) / cents,
        estorno_reais: reversed / cents,
        comprovantes: row._count.proofs,
      };
    });
  },
};
