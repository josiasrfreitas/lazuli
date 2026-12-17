import { CARD_FEE_BEARERS, schoolReceiptCents } from "@lazuli/domain";
import { paymentAmounts, receiptFields, studentPaymentWhere } from "../../finance/index.js";
import { category, dateLength, field, limit, quantity, type Source } from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { paymentColumns } from "./payments.js";

export const receipts: Source = {
  subject: "recebimentos por lançamento",
  key: "lista_recebimentos",
  example: "metodo=PIX",
  meaning:
    "Valor nominal e líquido da escola antes de estornos. Só a taxa paga pela escola reduz o nominal. A taxa do aluno é adicional. Devoluções e cancelamentos aparecem separados do líquido, na data original. Não confirma repasse bancário.",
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
    responsavel_taxa: field(
      "Quem paga a taxa",
      category(CARD_FEE_BEARERS, { STUDENT: "Aluno", SCHOOL: "Escola" }),
    ),
    liquido_reais: field("Líquido da escola antes de estornos", quantity("reais")),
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
    return complete(rows).map((row) => ({
      ...calendarDate(row.date.toISOString().slice(0, dateLength)),
      pagamento: references.token(row.id),
      pagador: references.token(row.payerId),
      metodo: row.method,
      valor_reais: row.amountCents / cents,
      taxa_reais: row.cardFeeCents / cents,
      responsavel_taxa: row.cardFeeBearer,
      liquido_reais: schoolReceiptCents(row) / cents,
      estorno_reais: paymentAmounts(row).reversed / cents,
      comprovantes: row._count.proofs,
    }));
  },
};
