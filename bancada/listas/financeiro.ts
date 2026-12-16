import { lista, data, iso } from "./base.js";
import { now } from "../chat/fixture.js";
import { Feedback } from "../chat/gate.js";
import { listInstallments } from "../../packages/api/src/finance/internal/installments.js";
import { listPayables } from "../../packages/api/src/finance/internal/expense-lists.js";
import { contractSelect, toRow } from "../../packages/api/src/finance/internal/contracts-select.js";
const limit = 5001;
function complete(total: number) {
  if (total >= limit) throw new Feedback("Mais de 5000 linhas. Restrinja o período com de e ate.");
}
export const financeiro = {
  lista_saidas: lista(
    "finance.payables finance.supplierPaymentHistory",
    "Alocação não estornada por dia do pagamento efetivo ao fornecedor.",
    async ({ tx, id, range }) => {
      const rows = await tx.supplierPaymentAllocation.findMany({
        where: {
          deletedAt: null,
          payment: {
            deletedAt: null,
            paidOn: range,
            OR: [{ reversal: null }, { reversal: { deletedAt: { not: null } } }],
          },
        },
        select: {
          paymentId: true,
          installmentId: true,
          amountCents: true,
          payment: { select: { paidOn: true, supplierId: true, method: true } },
          installment: { select: { dueDate: true, expenseId: true } },
        },
      });
      return rows.map((r) => ({
        ...data(r.payment.paidOn),
        pagamento: id(r.paymentId),
        parcela: id(r.installmentId),
        fornecedor: id(r.payment.supplierId),
        despesa: id(r.installment.expenseId),
        vencimento: iso(r.installment.dueDate),
        metodo: r.payment.method,
        valor_reais: r.amountCents / 100,
      }));
    },
  ),
  lista_recebimentos: lista(
    "finance.studentPayments",
    "Recebimento por lançamento, com taxa e líquido antes de estornos. Sem previsão de repasse.",
    async ({ tx, id, range }) => {
      const rows = await tx.paymentEntry.findMany({
        where: {
          deletedAt: null,
          date: range,
          allocations: {
            some: {
              deletedAt: null,
              installment: {
                order: {
                  OR: [
                    { contractId: { not: null } },
                    { beneficiaries: { some: { deletedAt: null } } },
                  ],
                },
              },
            },
          },
        },
        select: {
          id: true,
          date: true,
          amountCents: true,
          method: true,
          cardFeeCents: true,
          payerId: true,
          reversals: { where: { deletedAt: null }, select: { amountCents: true } },
        },
      });
      return rows.map((r) => ({
        ...data(r.date),
        pagamento: id(r.id),
        pagador: id(r.payerId),
        metodo: r.method,
        valor_reais: r.amountCents / 100,
        taxa_reais: r.cardFeeCents / 100,
        liquido_reais: (r.amountCents - r.cardFeeCents) / 100,
        estorno_reais: r.reversals.reduce((s, a) => s + a.amountCents, 0) / 100,
      }));
    },
  ),
  lista_parcelas: lista(
    "finance.installments",
    "Parcela por vencimento. Valor líquido após ajustes, desconto lançado e saldo cobrável. Aluno nulo se múltiplo.",
    async ({ tx, id, de, ate }) => {
      const page = await listInstallments({
        database: tx,
        now,
        values: { view: "all", page: 1, pageSize: limit, dueFrom: de, dueTo: ate },
      });
      if (page.view !== "all") throw new Feedback("Visão de parcelas inválida.");
      complete(page.total);
      const extras = await tx.installment.findMany({
        where: { id: { in: page.rows.map((r) => r.installmentId) } },
        select: {
          id: true,
          order: { select: { contractId: true } },
          adjustments: {
            where: { deletedAt: null, type: "DISCOUNT" },
            select: { amountCents: true },
          },
        },
      });
      const byId = new Map(extras.map((e) => [e.id, e]));
      return page.rows.map((r) => {
        const e = byId.get(r.installmentId)!;
        return {
          ...data(r.dueDate),
          vencimento: r.dueDate,
          parcela: id(r.installmentId),
          contrato: id(e.order.contractId),
          pedido: id(r.orderId),
          numero: r.sequenceNumber,
          tipo: r.origin,
          pagador: id(r.payer.id),
          aluno: r.beneficiaries.length === 1 ? id(r.beneficiaries[0].studentId) : null,
          beneficiarios: r.beneficiaries.length,
          original_reais: r.originalAmountCents / 100,
          liquido_reais: r.expectedAmountCents / 100,
          desconto_reais: e.adjustments.reduce((sum, a) => sum - a.amountCents, 0) / 100,
          pago_reais: r.paidAmountCents / 100,
          saldo_reais: r.collectibleBalanceCents / 100,
          situacao: r.status,
          dias_atraso: r.overdueDays,
          quitacao: r.paidOn ?? null,
        };
      });
    },
  ),
  lista_pagamentos: lista(
    "finance.installmentPayments",
    "Alocação de pagamento por data de recebimento, valor líquido de estornos. Conte pagamentos distintos.",
    async ({ tx, id, range }) => {
      const rows = await tx.paymentAllocation.findMany({
        where: { deletedAt: null, paymentEntry: { deletedAt: null, date: range } },
        select: {
          paymentEntryId: true,
          installmentId: true,
          amountCents: true,
          paymentEntry: { select: { payerId: true, method: true, date: true } },
          reversals: {
            where: { deletedAt: null, reversal: { deletedAt: null } },
            select: { amountCents: true },
          },
          installment: { select: { order: { select: { kind: true, contractId: true } } } },
        },
        take: limit,
      });
      complete(rows.length);
      return rows.map((r) => {
        const estorno = r.reversals.reduce((sum, v) => sum + v.amountCents, 0);
        return {
          ...data(r.paymentEntry.date),
          pagamento: id(r.paymentEntryId),
          pagador: id(r.paymentEntry.payerId),
          parcela: id(r.installmentId),
          contrato: id(r.installment.order.contractId),
          tipo: r.installment.order.kind,
          metodo: r.paymentEntry.method,
          original_reais: r.amountCents / 100,
          estorno_reais: estorno / 100,
          valor_reais: (r.amountCents - estorno) / 100,
        };
      });
    },
  ),
  lista_despesas: lista(
    "finance.payables",
    "Parcela de despesa por vencimento, valor pago líquido de estornos e categoria cadastrada.",
    async ({ tx, id, de, ate, g }) => {
      const page = await listPayables(tx, {
        page: 1,
        pageSize: limit,
        status: "todas",
        dueFrom: de,
        dueTo: ate,
        sort: "vencimento",
      });
      complete(page.total);
      const expenses = await tx.expense.findMany({
        where: { id: { in: page.rows.map((r) => r.expenseId) } },
        select: {
          id: true,
          reason: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
        },
      });
      const byId = new Map(expenses.map((e) => [e.id, e]));
      return page.rows.map((r) => {
        const e = byId.get(r.expenseId)!;
        return {
          ...data(r.dueDate),
          vencimento: r.dueDate,
          despesa: id(r.expenseId),
          parcela: id(r.id),
          fornecedor: g.token(e.supplier.id, e.supplier.name, "FORNECEDOR"),
          categoria: e.reason ? g.token(e.reason.id, e.reason.name, "REF") : null,
          competencia: r.competence,
          valor_reais: r.amountCents / 100,
          pago_reais: (r.amountCents - r.openCents) / 100,
          saldo_reais: r.openCents / 100,
        };
      });
    },
  ),
  lista_contratos: lista(
    "finance.listContracts",
    "Contrato por data do acordo, com início e fim de vigência.",
    async ({ tx, id, range }) => {
      const rows = await tx.contract.findMany({
        where: { deletedAt: null, commandId: { not: null }, agreedOn: range },
        select: contractSelect,
        take: limit,
      });
      complete(rows.length);
      return rows.map((row) => {
        const r = toRow(row, { now });
        return {
          ...data(r.agreedOn),
          contrato: id(r.id),
          aluno: id(r.student.id),
          pagador: id(r.payer.id),
          inicio: r.startsOn,
          fim: r.endsOn,
          situacao: r.status,
          mensalidade_reais: r.monthlyAmountCents / 100,
          material_reais: r.materialAmountCents / 100,
          parcelas: r.installmentCount,
        };
      });
    },
  ),
};
