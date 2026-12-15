import type { Evidence } from "./evidence.js";
import { resolveQuantity, type CellSource, type Sources } from "./quantities.js";

const segments = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
const references = /\{\{([^{}]+)\}\}/gu;

export function sourceMap(current: Evidence[], history: Evidence[]): Sources {
  const sources: Sources = new Map();
  for (const [index, item] of current.entries()) sources.set(String(index + 1), item);
  for (const [index, item] of history.entries())
    sources.set(item.id ?? "h" + String(index + 1), item);
  return sources;
}
type Context = { sources: Sources; question: string; labels: Set<string> };
// Portuguese cardinals compose from these units, tens, hundreds and scales.
// Reject ambiguous articles too: their grammatical role cannot prove a quantity.
const numerals = new Set(
  [
    "zero um uma dois duas tres quatro cinco seis sete oito nove dez onze doze treze catorze quatorze quinze dezesseis dezessete dezoito dezenove",
    "vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento mil milhares milhao milhoes bilhao bilhoes trilhao trilhoes",
    "duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos",
    "duzentas trezentas quatrocentas quinhentas seiscentas setecentas oitocentas novecentas",
    "meia metade dobro triplo duzia duzias",
  ]
    .join(" ")
    .split(" "),
);
function words(text: string): string {
  return (
    " " +
    text
      .toLocaleLowerCase("pt-BR")
      .normalize("NFKD")
      .replaceAll(/\p{M}/gu, "")
      .replaceAll(/[^\p{L}]+/gu, " ")
      .trim() +
    " "
  );
}
const year = 2000;
const months = Array.from({ length: 12 }, (_value, index) =>
  words(new Date(year, index, 1).toLocaleString("pt-BR", { month: "long" })),
);
const units = ["real", "reais", "parcela", "parcelas", "aluno", "alunos", "turma", "turmas"].map(
  (label) => words(label),
);
function evidenceLabels(sources: Sources): Set<string> {
  const labels = new Set(units);
  if (sources.size > 0) for (const month of months) labels.add(month);
  for (const item of sources.values()) {
    for (const field of item.fields) labels.add(words(field.label));
    for (const row of item.rows)
      for (const axis of item.axes) labels.add(words(String(row[axis.name] ?? "")));
    for (const filter of item.request.filters) labels.add(words(String(filter.value)));
  }
  labels.delete("  ");
  return labels;
}
function bare(text: string, labels: Set<string>): boolean {
  const normalized = words(text);
  return (
    /\p{N}|\{\{|\}\}/u.test(text) ||
    normalized.split(" ").some((word) => numerals.has(word)) ||
    [...labels].some((label) => normalized.includes(label))
  );
}
function quoted(question: string): Fragment | null {
  const match =
    /^[^\p{N}$+-]*?(R\$\s*[+-]?\d+(?:\.\d{3})*(?:,\d+)?|[+-]?\d+(?:,\d+)?%)\s*[?!.]?\s*$/u.exec(
      question,
    );
  const amount = match?.[1];
  if (!amount) return null;
  return {
    text: "Valor informado por você, sem confirmação pelos dados: " + amount + ". ",
    sources: [],
    dropped: 0,
  };
}
type Fragment = { text: string; sources: CellSource[]; dropped: number };
function sentence(segment: string, context: Context): Fragment | null {
  const prose = segment.replaceAll(references, "");
  if (/^\s*\{\{pergunta\}\}\.?\s*$/u.test(segment)) return quoted(context.question);
  if (bare(prose, context.labels)) return null;
  // A factual sentence is a list of complete claims, never slots inside prose.
  if (segment !== prose && !/^\s*(?:[,;]\s*|(?:e|ou|versus)\s+)*[.!?]?\s*$/iu.test(prose))
    return null;
  const sources: CellSource[] = [];
  let offset = 0;
  try {
    const text = segment.replaceAll(
      references,
      (token, ...[body, index]: [string, number, string]) => {
        const quantity = resolveQuantity(body, context.sources);
        offset += quantity.label.length;
        sources.push({ value: quantity.value, detail: quantity.detail, start: index + offset });
        offset += quantity.value.length - token.length;
        return quantity.label + quantity.value;
      },
    );

    return { text, sources, dropped: 0 };
  } catch {
    return null;
  }
}
export function checkSentences(
  raw: string,
  { sources, question }: { sources: Sources; question: string },
): Fragment {
  const context = { sources, question, labels: evidenceLabels(sources) };
  const result: Fragment = { text: "", sources: [], dropped: 0 };
  const parts = raw.trim().split(/(?<=[.!?]\s)(?=\{\{)/u);
  for (const { segment } of parts.flatMap((part) => [...segments.segment(part)])) {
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
  "Cada fato numérico ocupa uma frase só de tokens, como {{1:0:medida}}. ou {{1:0:medida}} e {{1:1:medida}}. O servidor escreve medida, grupo, filtro, período e valor juntos. Nunca acrescente palavras nem moeda a essa frase. Use {{id:linha:medida}} (id do resultado ou h do histórico, primeira linha 0, total para totais, nome exato). Para operações use {{diff(id:linha:medida,id:linha:medida)}} ou sum, min, max, count, share (primeiro sobre segundo), variation (variação percentual do novo sobre o antigo), times (quantas vezes o primeiro contém o segundo). * abrange as linhas retornadas. Escreva comentários separados sem algarismos, datas, números por extenso (inclusive um e uma) ou nomes de medidas, unidades, grupos e meses. Use tokens para toda comparação e, ao sugerir continuidade, cite apenas o eixo possível. Períodos vêm das células. Só para repetir sem confirmar o único valor digitado pela pessoa, use {{pergunta}} em frase isolada.";
