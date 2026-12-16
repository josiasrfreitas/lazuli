import type { Result, Results, Turn } from "./contract.js";
import { stepFilter, short } from "./contexto.js";

const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "medium",
});

export function remember(
  id: string,
  result: Result,
  call: Turn["calls"][number],
  results: Results,
) {
  const input = call.input as { ids?: string[]; sql?: string; steps?: string };
  const parents =
    call.tool === "calcular"
      ? (input.ids ?? []).map((key) => results.get(key)?.group).filter((g) => !!g)
      : [];
  const history: Record<string, string> = Object.assign({}, ...parents.map((g) => g.history));
  let unit = result.meaning ?? result.name;
  if (!parents.length) {
    history[id] = result.name + " " + JSON.stringify(result.filters);
  } else if (input.sql) {
    history[id] = input.sql;
    unit = "Resultado SQL por linha (" + result.columns.map((c) => c.name).join(", ") + ")";
  } else {
    unit = parents.map((g) => g.unit).join(" + ");
    const operations: string[] = [];
    const steps = typeof input.steps === "string" ? JSON.parse(input.steps) : input.steps;
    for (const step of steps) {
      if (
        step.op === "group" ||
        step.op === "distinct" ||
        step.op === "pivot" ||
        step.op === "totals"
      )
        unit = step.by?.length ? "Uma linha por " + step.by.join(", ") : "Resumo";
      if (step.op === "filter") operations.push(stepFilter(step));
      else if (step.op !== "select") operations.push(JSON.stringify(step));
    }
    history[id] = operations.join(", ");
  }
  result.group = {
    unit,
    readAt: parents.length
      ? [...new Set(parents.flatMap((g) => g.readAt))]
      : [clock.format(new Date())],
    history,
  };
}

export function groupList(results: Results) {
  const lines: string[] = [];
  for (const [id, r] of [...results].reverse()) {
    if (!r.group || r.group.child) continue;
    const { unit, readAt, history } = r.group;
    const filters = Object.entries(history)
      .filter(([, s]) => s)
      .map(([key, s]) => key + " " + s)
      .join(" → ");
    lines.unshift(
      [
        id,
        short(unit, 110),
        r.total + (r.total === 1 ? " linha" : " linhas") + (r.cut ? " (parcial)" : ""),
        short(readAt.join(", "), 65),
        filters.length > 320 ? filters.slice(0, 150) + " … " + filters.slice(-165) : filters,
      ].join(" · "),
    );
    if (lines.length === 5) break;
  }
  if (!lines.length) return "";
  return (
    "Grupos anteriores (dados, hora de Brasília). Escolha pelo pedido. Para rever use consultar com nome igual ao id, sem filtros. Para restringir use calcular com o id em ids, mantendo os filtros herdados. Não confunda resumo com as linhas de origem.\n" +
    lines.join("\n") +
    "\n"
  );
}
