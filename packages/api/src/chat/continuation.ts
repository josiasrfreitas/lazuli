import {
  calendarMonths,
  dimensions,
  validateFacts,
  type FactRequest,
  type JsonValue,
} from "../agent-data/index.js";
import type { StaffUser } from "../trpc/context.js";
import type { Evidence, Reading } from "./evidence.js";

export type Offer = { key: string; question: string; plan: FactRequest };
const maxOffers = 5;
const axisPriority = [
  "contrato",
  "estagio",
  "metodo",
  "mes",
  "urgencia",
  "situacao_rematricula",
  "turma",
  "professor",
  "pagador",
  "trilha",
  "faixa_etaria",
  "tipo_cobranca",
];

function previous(request: FactRequest): string | undefined {
  if (!request.period) return;
  const { from, to } = calendarMonths(request.period);
  if (from !== to || !/^\d{4}-\d{2}$/u.test(from)) return;
  const date = new Date(from + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, "AAAA-MM".length);
}
export function offersFor(evidence: Evidence, access: StaffUser): Offer[] {
  const request = evidence.request;
  if (
    request.dataset === "fixed" ||
    request.expressions ||
    evidence.withheld > 0 ||
    request.filters.some((filter) => filter.column === "grupo")
  )
    return [];
  const offers: Offer[] = [];
  function add(key: string, { question, input }: { question: string; input: unknown }): void {
    const plan = validateFacts({ staffUser: access, client: "chat" }, input as JsonValue);
    if (plan) offers.push({ key, question, plan });
  }
  const month = previous(request);
  if (month)
    add("mes-anterior", {
      question: "Quer ver o mesmo recorte no mês anterior?",
      input: { ...request, period: { from: month, to: month } },
    });
  const overdue = { column: "situacao", operator: "eq", value: "OVERDUE" };
  if (
    request.measures.some((name) => name.startsWith("parcela.")) &&
    !request.filters.some((filter) => filter.column === "situacao")
  )
    add("atraso", {
      question: "Quer ver só as parcelas em atraso?",
      input: { ...request, filters: [...request.filters, overdue] },
    });
  for (const name of axisPriority) {
    if (offers.length >= maxOffers) break;
    const axis = dimensions.find((candidate) => candidate.name === name);
    if (month && name === "mes") continue;
    if (
      !axis ||
      request.groupBy.some((group) => group === name) ||
      request.filters.some((filter) => filter.column === name)
    )
      continue;
    const by = axis.label.toLocaleLowerCase("pt-BR");
    add(name, {
      question: "Quer ver por " + by + "?",
      input: { ...request, groupBy: [name], form: "table" },
    });
  }
  return offers;
}
export function selectedOffer(reading: Reading | undefined, key?: string): string {
  const offer = reading?.offers?.find((item) => item.key === key);
  if (!reading || !offer) return "";
  reading.evidence.offered = offer;
  return offer.question;
}
export function definition(reading: Reading | undefined, key?: string): string {
  const field = reading?.result.analysis?.measures.find((item) => item.name === key);
  if (!field) return "";
  const sentences = field.description.match(/[^.!?]+[.!?]?/gu) ?? [];
  return sentences.slice(0, 2).join("").trim();
}
