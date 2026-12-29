import type { Row } from "../result.js";
import { agreementInstallments } from "./agreements.js";
import { field, quantity, type Source } from "./contract.js";
import { cents } from "./events.js";

const detail = agreementInstallments.columns;
function sum(rows: Row[], fieldName: string): number {
  return rows.reduce((total, row) => total + Math.round(Number(row[fieldName]) * cents), 0) / cents;
}
function summarize(rows: Row[]): Row[] {
  const byAgreement = new Map<string, Row[]>();
  const latest = new Map<string, Row>();
  for (const row of rows) {
    const key = String(row.acordo);
    const group = byAgreement.get(key) ?? [];
    group.push(row);
    byAgreement.set(key, group);
    latest.set(String(row.parcela), row);
  }
  return [...byAgreement.values()].map((group) => {
    const first = group[0]!;
    const current = group.filter((row) => latest.get(String(row.parcela)) === row);
    return {
      data: first.data!,
      mes: first.mes!,
      dia_semana: first.dia_semana!,
      acordo: first.acordo!,
      tipo_acordo: first.tipo_acordo!,
      so_adiou: group.every((row) => row.so_adiou),
      negociador: first.negociador!,
      pagador: first.pagador!,
      aluno: first.aluno!,
      contrato: first.contrato!,
      parcelas: group.length,
      parcelas_vencidas: current.filter((row) => row.vencida_em_aberto).length,
      anterior_reais: sum(group, "anterior_reais"),
      acordado_reais: sum(group, "acordado_reais"),
      desconto_reais: sum(group, "desconto_reais"),
      saldo_reais: sum(current, "saldo_reais"),
      proximo_vencimento:
        current
          .flatMap((row) =>
            typeof row.proximo_vencimento === "string" ? [row.proximo_vencimento] : [],
          )
          .toSorted()[0] ?? null,
    };
  });
}

export const agreements: Source = {
  ...agreementInstallments,
  key: "lista_acordos",
  subject: "acordos de pagamento",
  meaning:
    "Um acordo por linha. Saldo e parcelas vencidas contam cada parcela só no último acordo do recorte. so_adiou=true mudou só o vencimento: é adiamento, não parcelamento nem desconto. O saldo já está em lista_parcelas, nunca some as duas. Detalhes em lista_parcelas_acordos.",
  columns: {
    data: detail.data!,
    mes: detail.mes!,
    dia_semana: detail.dia_semana!,
    acordo: detail.acordo!,
    tipo_acordo: detail.tipo_acordo!,
    so_adiou: detail.so_adiou!,
    negociador: detail.negociador!,
    pagador: detail.pagador!,
    aluno: detail.aluno!,
    contrato: detail.contrato!,
    parcelas: field("Parcelas", quantity("count")),
    parcelas_vencidas: field("Parcelas vencidas em aberto", quantity("count")),
    anterior_reais: detail.anterior_reais!,
    acordado_reais: detail.acordado_reais!,
    desconto_reais: detail.desconto_reais!,
    saldo_reais: detail.saldo_reais!,
    proximo_vencimento: detail.proximo_vencimento!,
  },
  async query(context) {
    return summarize(await agreementInstallments.query(context));
  },
};
