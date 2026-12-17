import type { Evidence } from "./evidence.js";
import { resolveQuantity, type CellSource, type Sources } from "./quantities.js";

const segments = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
const maxFacts = 2;
const references = /\{\{([^{}]+)\}\}/gu;

export function sourceMap(current: Evidence[], history: Evidence[]): Sources {
  const sources: Sources = new Map();
  for (const [index, item] of current.entries()) sources.set(String(index + 1), item);
  for (const [index, item] of history.entries())
    sources.set(item.id ?? "h" + String(index + 1), item);
  return sources;
}
type Context = { sources: Sources; question: string };
const openings = new Map([
  ["dados", "Aqui estão os dados."],
  ["resumo", "Veja o resumo."],
  [
    "limite",
    "Não consigo consultar esse assunto por aqui. Isso não indica se há registros na escola.",
  ],
  ["causa", "Os dados disponíveis não permitem afirmar a causa."],
  ["previsao", "A projeção segue os vencimentos registrados, sem garantir a entrada no caixa."],
]);
function unreferenced(segment: string, context: Context): Fragment | null {
  const opening = /^\s*\{\{abertura:([a-z]+)\}\}\.?\s*$/u.exec(segment);
  if (opening) {
    const text = openings.get(opening[1]!);
    return text ? { text: text + " ", sources: [], dropped: 0 } : null;
  }
  if (/\p{N}|\{\{|\}\}/u.test(segment)) return null;
  if (context.sources.size > 0 && !segment.trimEnd().endsWith("?")) return null;
  return { text: segment, sources: [], dropped: 0 };
}
function quoted(question: string): Fragment | null {
  const match =
    /^[^\p{N}\p{Pd}−$+]*?(R\$\s*[+-]?\d+(?:\.\d{3})*(?:,\d+)?|[+-]?\d+(?:,\d+)?%)\s*[?!.]?\s*$/u.exec(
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
  if (segment === prose || segment.includes("{{abertura:")) return unreferenced(segment, context);
  // A factual sentence is a list of complete claims, never slots inside prose.
  if (!/^\s*(?:[,;]\s*|(?:e|ou|versus)\s+)*[.!?]?\s*$/iu.test(prose)) return null;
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
  const context = { sources, question };
  const result: Fragment = { text: "", sources: [], dropped: 0 };
  const normalized = raw
    .trim()
    .replaceAll(/(\{\{abertura:[a-z]+\}\})\s+(?=\{\{)/gu, "$1. ")
    .replaceAll(/(\}\})\s+(?=\{\{)/gu, "$1. ");
  const parts = normalized.split(/(?<=[.!?]\s)(?=\{\{)/u);
  for (const { segment } of parts.flatMap((part) => [...segments.segment(part)])) {
    const part = sentence(segment, context);
    if (!part) {
      result.dropped++;
      continue;
    }
    if (part.sources.length + result.sources.length > maxFacts) continue;
    for (const entry of part.sources)
      result.sources.push({ ...entry, start: entry.start + result.text.length });
    result.text += part.text;
  }
  result.text = result.text.trimEnd();
  return result;
}
export const citationRule =
  "Cada fato numérico ocupa uma frase só de tokens, como {{1:0:medida}}. ou {{1:0:medida}} e {{1:1:medida}}. O servidor escreve medida, grupo, filtro, período e valor juntos. Nunca acrescente palavras nem moeda a essa frase. Use {{id:linha:medida}} (id do resultado ou h do histórico, primeira linha 0, total para totais, nome exato). Para operações use {{diff(id:linha:medida,id:linha:medida)}} ou sum, min, max, count, share (primeiro sobre segundo), variation (variação percentual do novo sobre o antigo), times (quantas vezes o primeiro contém o segundo). * abrange as linhas retornadas. Com resultados atuais ou no histórico, cada frase deve ser só referências, uma pergunta de continuidade sem algarismos terminada em ? ou uma abertura isolada: {{abertura:dados}}, {{abertura:resumo}}, {{abertura:previsao}} para projeções, {{abertura:limite}} para assunto indisponível ou {{abertura:causa}} se faltarem evidências sobre a causa. Sem outros comentários. Use {{pergunta}} só para citar sem confirmar o único valor digitado pela pessoa.";
