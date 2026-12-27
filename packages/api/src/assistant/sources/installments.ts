import { weekdayOf } from "@lazuli/domain";
import { OrderKind } from "@lazuli/db/prisma";
import { financeInstallmentStatusSchema, type FinanceInstallmentRow } from "@lazuli/validators";
import { installmentSnapshot, installmentDetails } from "../../finance/index.js";
import {
  dateFields,
  day,
  month,
  category,
  field,
  label,
  reference,
  person,
  quantity,
  flag,
  weekdayLabels,
  weekdayDisplay,
  weekdayNames,
  SourceError,
  type Source,
  type ReadContext,
} from "./contract.js";
import { describedCharge } from "./labels.js";
const money = quantity("reais");
const cents = 100;

// paidOn also exists for a partial payment or a reopened balance.
function settlementDate(item: FinanceInstallmentRow): string | null {
  return item.status === "PAID" ? (item.paidOn ?? null) : null;
}

function installmentGroup(origin: OrderKind, negotiated: boolean): "normal" | "outra" | "acordo" {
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
  subject: "mensalidades e parcelas",
  key: "lista_parcelas",
  example: "tipo=TUITION",
  date: { column: "data", basis: "snapshot", meaning: "Vencimento da parcela. Saldo de hoje." },
  meaning:
    "Parcela por vencimento. Previsão com descontos aplicáveis e saldo previsto sem encargos futuros. Desconto lançado é o já registrado. saldo_reais = saldo_vencido_reais + saldo_a_vencer_reais. Aluno nulo se múltiplo.",
  paths: ["finance.installments"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    dia_semana: field("Dia da semana", {
      ...category(weekdayLabels, weekdayDisplay),
      unit: "weekday",
    }),
    vencimento: field("Vencimento", day),
    parcela: field("Parcela", reference),
    contrato: field("Contrato", reference),
    pedido: field("Pedido", reference),
    numero: field("Número", quantity("ordinal")),
    tipo: field(
      "Tipo",
      category(Object.values(OrderKind), {
        TUITION: "Mensalidade",
        ENROLLMENT_FEE: "Taxa de matrícula",
        MATERIAL: "Material",
        OTHER: "Outro",
      }),
    ),
    descricao: field("Descrição da cobrança", label),
    pagador: field("Pagador", person),
    aluno: field("Aluno", person),
    beneficiarios: field("Beneficiários", quantity("people")),
    original_reais: field("Valor original", money),
    liquido_reais: field("Previsto com descontos", money),
    desconto_reais: field("Desconto", money),
    pago_reais: field("Valor pago", money),
    saldo_reais: field("Falta pagar", money),
    saldo_vencido_reais: field("Saldo vencido", money),
    saldo_a_vencer_reais: field("Saldo a vencer", money),
    situacao: field(
      "Situação",
      category(financeInstallmentStatusSchema.options, {
        WAIVED: "Dispensada",
        PAID: "Paga",
        OVERDUE: "Em atraso",
        DUE_THIS_MONTH: "Vence neste mês",
        UPCOMING: "A vencer",
      }),
    ),
    dias_atraso: field("Dias de atraso", quantity("days")),
    quitacao: field("Quitação", day),
    grupo: field("Grupo", category(groups, { normal: "Normal", outra: "Outra", acordo: "Acordo" })),
    em_aberto: field("Em aberto", flag),
    vencida_em_aberto: field("Vencida em aberto", flag),
  },
  query: installmentRows,
};
export async function installmentRows(
  { tx, now, from, to, references, personIds }: ReadContext,
  installmentIds?: readonly string[],
): ReturnType<Source["query"]> {
  const rows = await installmentSnapshot(tx, {
    now,
    installmentIds,
    dueFrom: from,
    dueTo: to,
    payerIds: personIds?.get("pagador"),
  });
  if (!rows)
    throw new SourceError(
      "Mais de 5000 linhas. Restrinja o período com de e ate.",
      "read_too_many_rows",
    );
  const details = await installmentDetails(
    tx,
    rows.map((item) => item.installmentId),
  );
  return rows.map((item) => {
    const extra = details.get(item.installmentId);
    if (!extra) throw new Error("Missing installment");
    const [only] = item.beneficiaries;
    const balance = item.forecastBalanceCents / cents;
    const open = balance > 0;
    const overdue = open && item.overdueDays > 0;
    return {
      ...dateFields(item.dueDate),
      dia_semana: weekdayNames[weekdayOf(item.dueDate)],
      vencimento: item.dueDate,
      parcela: references.token(item.installmentId),
      contrato: extra.contractId ? references.token(extra.contractId) : null,
      pedido: references.token(item.orderId),
      numero: item.sequenceNumber,
      tipo: item.origin,
      descricao: describedCharge(references, item.description),
      pagador: references.token(item.payer.id),
      aluno: item.beneficiaries.length === 1 && only ? references.token(only.studentId) : null,
      beneficiarios: item.beneficiaries.length,
      original_reais: item.originalAmountCents / cents,
      liquido_reais: item.forecastCents / cents,
      desconto_reais: extra.discountCents / cents,
      pago_reais: item.paidAmountCents / cents,
      saldo_reais: balance,
      saldo_vencido_reais: overdue ? balance : 0,
      saldo_a_vencer_reais: open && !overdue ? balance : 0,
      situacao: item.status,
      dias_atraso: open ? item.overdueDays : null,
      quitacao: settlementDate(item),
      em_aberto: open,
      vencida_em_aberto: overdue,
      grupo: installmentGroup(item.origin, extra.negotiated),
    };
  });
}
