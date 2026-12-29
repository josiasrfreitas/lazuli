import type { ChartForm } from "./answer.js";
import type { JsonValue } from "../catalog/definition.js";
import { timeRequired } from "./chart.js";

/*
 * Why a visual was refused or adapted, in the words of the school. What the model reads to correct
 * itself names columns and results; none of that reaches the person or stays in the history.
 */

/** The first that fits a refusal wins. */
const reasons: readonly (readonly [RegExp, string])[] = [
  [/repetido|uma vez em x/u, "há mais de um valor para o mesmo ponto"],
  [/data ou mês/u, "falta uma data ou um mês para cada valor"],
  [/recorte de uma lista/u, "a lista mostra só uma parte dos registros"],
  [/soma comprovada|não somam 100%/u, "esses valores não se somam, como médias e percentuais"],
  [/split admite|valores em cada eixo/u, "são séries demais para ler em um gráfico"],
  [/2 a 8 categorias/u, "esse formato só serve para 2 a 8 categorias"],
  [/vazio|nenhum valor/u, "não há valores para mostrar"],
  [/negativ|maior que zero|soma positiva/u, "há valores negativos ou zerados"],
  [/mesma unidade/u, "as medidas não têm a mesma unidade"],
  [/uma linha\. Agregue/u, "há mais de um valor para cada indicador"],
  [/inexistente|indisponível/u, "os dados pedidos não estão neste resultado"],
];
export function reasonFor(problem: string): string {
  return (
    reasons.find(([pattern]) => pattern.test(problem))?.[1] ??
    "esse formato não serve para estes dados"
  );
}

const names: Record<ChartForm, string> = {
  bar: "gráfico de barras",
  "bar-horizontal": "gráfico de barras horizontais",
  stacked: "gráfico de barras empilhadas",
  "stacked-100": "gráfico de barras 100%",
  line: "gráfico de linha",
  area: "gráfico de área",
  combo: "gráfico de barras e linha",
  ring: "gráfico em anel",
  pie: "gráfico em pizza",
  heatmap: "mapa de calor",
};
/** What was asked for, as the person would call it. */
export function visualName(value: JsonValue | object): string {
  const { type, form } = (value ?? {}) as { type?: JsonValue; form?: JsonValue };
  if (type === "table") return "tabela";
  if (type === "numbers") return "quadro de indicadores";
  return typeof form === "string" && Object.hasOwn(names, form)
    ? names[form as ChartForm]
    : "gráfico";
}

export function tableNote(problem: string): string {
  return problem.endsWith(timeRequired)
    ? "Para mostrar a evolução, preciso de datas ou meses. Veja os valores em tabela."
    : "Mostro em tabela porque " + reasonFor(problem) + ".";
}

/** One line for the next turn: what did not appear as asked, why, and what took its place. */
export function refusalNote(
  value: JsonValue | object,
  { problem, instead }: { problem: string; instead?: string },
): string {
  const outcome = instead ? " No lugar saiu " + instead + "." : " Nada saiu no lugar.";
  return (
    "Não apareceu como pedido: " +
    visualName(value) +
    ", porque " +
    reasonFor(problem) +
    "." +
    outcome
  );
}
