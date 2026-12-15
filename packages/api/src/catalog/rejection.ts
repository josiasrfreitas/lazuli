import { MAX_GROUPS } from "./datasets/receivables.js";
const reasons = {
  unknown_axis: "Agrupamento indisponível nesta consulta. Use ",
  too_many_groups: `A consulta ultrapassou o limite de ${MAX_GROUPS} grupos. Aplique um filtro ou reduza o período.`,
  measure_needs_axis: "Para o ticket mensal, inclua o mês (mes) no agrupamento.",
  invalid_period:
    'Período inválido. Use period {from: "AAAA-MM", to: "AAAA-MM"} em ordem crescente ou retire o período para dados atuais.',
  not_permitted: "Você não tem permissão para consultar esses dados.",
  invalid: "Confira as medidas, os filtros e o agrupamento da consulta.",
};
export type Reason = keyof typeof reasons;
export function rejection(
  code: Reason,
  axes: string[] = [],
): { status: "invalid"; code: Reason; message: string } {
  return { status: "invalid", code, message: reasons[code] + axes.join(", ") };
}
