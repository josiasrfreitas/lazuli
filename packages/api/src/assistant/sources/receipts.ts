import { paymentAmounts, receiptFields, studentPaymentWhere } from "../../finance/index.js";
import { dateLength, field, limit, quantity, type Source } from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { paymentColumns } from "./payments.js";

export const receipts: Source = {
  subject: "recebimentos por lançamento",
  key: "lista_recebimentos",
  example: "metodo=PIX",
  meaning:
    "Recebimento por lançamento, com taxa e líquido antes de estornos. Líquido é o valor lançado menos a taxa, inclusive se cobrada do aluno. Estornos na data original. Não confirma repasse bancário.",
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
    taxa_reais: field("Taxa", quantity("reais")),
    liquido_reais: field("Valor menos taxa", quantity("reais")),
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
        reversals: { where: { deletedAt: null }, select: { amountCents: true } },
      },
      take: limit + 1,
    });
    return complete(rows).map((row) => ({
      ...calendarDate(row.date.toISOString().slice(0, dateLength)),
      pagamento: references.token(row.id),
      pagador: references.token(row.payerId),
      metodo: row.method,
      valor_reais: row.amountCents / cents,
      taxa_reais: row.cardFeeCents / cents,
      liquido_reais: (row.amountCents - row.cardFeeCents) / cents,
      estorno_reais: paymentAmounts(row).reversed / cents,
      comprovantes: row._count.proofs,
    }));
  },
};
