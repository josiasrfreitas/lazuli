import { measures } from "../agent-data/index.js";
import type { Evidence } from "./evidence.js";
import { resolveQuantity, type Quantity, type CellSource, type Sources } from "./quantities.js";

const segments = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
const references = /\{\{([^{}]+)\}\}/gu;
const calendarYear = 2000;
const yearDigits = 4;
const monthDigits = 2;
const months = Array.from({ length: 12 }, (_value, index) =>
  new Date(calendarYear, index, 1).toLocaleString("pt-BR", { month: "long" }),
);
const names = new Map<string, string[]>([
  ["parcela.previsto", ["previsto", "prevista", "previsão", "previsao", "previstos", "previstas"]],
  ["parcela.saldo", ["saldo", "em aberto", "a receber"]],
  ["parcela.parcelas", ["quantidade de parcelas", "número de parcelas"]],
  ["parcela.taxa_recebimento", ["taxa de recebimento"]],
  [
    "pagamento.recebido",
    ["recebemos", "recebeu", "recebido", "recebidos", "entrou", "entraram", "caixa"],
  ],
  ["chamada.frequencia", ["frequência", "frequencia"]],
  ["despesas", ["despesa", "despesas", "gastamos", "gastos"]],
  ["matricula.ativos", ["matrículas ativas"]],
  ["aluno.total", ["alunos ativos"]],
]);
for (const metric of measures) {
  const label = metric.label.toLocaleLowerCase("pt-BR");
  const terms = names.get(metric.name) ?? [];
  if (metric.name !== "parcela.parcelas" && !terms.includes(label)) terms.push(label);
  names.set(metric.name, terms);
}
export function measureWords(name: string, label: string): string[] {
  const short = name.split(".").at(-1);
  const registered = measures.find((metric) => metric.name.split(".").at(-1) === short);
  return names.get(name) ?? names.get(registered?.name ?? "") ?? [label.toLocaleLowerCase("pt-BR")];
}
export function sourceMap(current: Evidence[], history: Evidence[]): Sources {
  const sources: Sources = new Map();
  for (const [index, item] of current.entries()) sources.set(String(index + 1), item);
  for (const [index, item] of history.entries())
    sources.set(item.id ?? "h" + String(index + 1), item);
  return sources;
}
function fold(text: string): string {
  return (
    " " +
    text
      .toLocaleLowerCase("pt-BR")
      .replaceAll(/[^\p{L}]+/gu, " ")
      .trim() +
    " "
  );
}
function conflicting(text: string, quantities: Quantity[]): boolean {
  const prose = fold(text);
  const cells = quantities.flatMap((quantity) => quantity.cells);
  const terms = new Set(cells.flatMap((entry) => measureWords(entry.name, entry.name)));
  for (const words of names.values()) {
    if (words.some((word) => terms.has(word))) continue;
    if (words.some((word) => prose.includes(fold(word)))) return true;
  }
  const dates = cells.flatMap((entry) => entry.group.match(/\d{4}-\d{2}/gu) ?? []);
  return (
    dates.length > 0 &&
    months.some(
      (month, index) =>
        prose.includes(fold(month)) &&
        !dates.some((date) => Number(date.slice(-monthDigits)) === index + 1),
    )
  );
}
function dateTokens(items: Evidence[]): Set<string> {
  const dates = new Set<string>();
  for (const item of items) {
    const values = [
      item.today,
      item.request.period?.from,
      item.request.period?.to,
      ...item.rows.flatMap((row) => Object.values(row)),
    ];
    for (const value of values) {
      if (typeof value !== "string" || !/^\d{4}(?:-\d{2}){0,2}$/u.test(value)) continue;
      dates.add(value);
      dates.add(value.slice(0, yearDigits));
      dates.add(value.split("-").toReversed().join("/"));
    }
  }
  return dates;
}
type Context = { sources: Sources; question: string; dates: Set<string> };
function bare(text: string, { question, dates }: Context): boolean {
  const unquoted = text.replaceAll(/["“]([^"”]+)["”]/gu, (match, quote: string) =>
    question.includes(quote) ? "" : match,
  );
  const rest = unquoted.replaceAll(
    /(?<!R\$\s*)\b(?:\d{2}\/){0,2}\d{4}(?:-\d{2}){0,2}\b(?!,\d|%|\s*mil)/gu,
    (token, index: number) =>
      dates.has(token) &&
      (/[-/]/u.test(token) ||
        /(?:em|de|desde|até|ano|entre|para|a)\s+$/iu.test(unquoted.slice(0, index)))
        ? ""
        : token,
  );
  return /\p{N}|\{\{|\}\}/u.test(rest);
}
type Fragment = { text: string; sources: CellSource[]; dropped: number };
function sentence(segment: string, context: Context): Fragment | null {
  const prose = segment.replaceAll(references, "");
  if (bare(prose, context)) return null;
  const quantities: Quantity[] = [];
  const sources: CellSource[] = [];
  let offset = 0;
  try {
    const text = segment.replaceAll(
      references,
      (token, ...[body, index]: [string, number, string]) => {
        const quantity = resolveQuantity(body, context.sources);
        quantities.push(quantity);
        sources.push({ value: quantity.value, detail: quantity.detail, start: index + offset });
        offset += quantity.value.length - token.length;
        return quantity.value;
      },
    );
    if (quantities.length > 0 && conflicting(prose, quantities)) return null;
    return { text, sources, dropped: 0 };
  } catch {
    return null;
  }
}
export function checkSentences(
  raw: string,
  { sources, question }: { sources: Sources; question: string },
): Fragment {
  const context = { sources, question, dates: dateTokens([...sources.values()]) };
  const result: Fragment = { text: "", sources: [], dropped: 0 };
  for (const { segment } of segments.segment(raw.trim())) {
    const part = sentence(segment, context);
    if (!part) {
      result.dropped++;
      continue;
    }
    for (const entry of part.sources)
      result.sources.push({ ...entry, start: entry.start + result.text.length });
    result.text += part.text;
  }
  result.text = result.text.trimEnd();
  return result;
}
export const citationRule =
  "Escreva quantidades só como {{id:linha:medida}} (id do resultado ou h do histórico, primeira linha 0, total para totais, nome exato da medida). Sem algarismos soltos, sem prefixo de moeda nem %. Para cálculos use {{diff(id:linha:medida,id:linha:medida)}} ou sum, min, max, count, share (primeiro sobre segundo), variation (novo sobre antigo). * como linha abrange todas as linhas de uma medida. Use os termos de cada medida. Não troque grupos ou datas.";
