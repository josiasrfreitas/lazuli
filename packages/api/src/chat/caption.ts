import type { Evidence, Reading } from "./evidence.js";

function interval(request: Evidence["request"], today: string): string {
  const { period, filters } = request;
  const dates = period ? period.from + " a " + period.to : "sem período · " + today;
  const cuts = filters.map((filter) =>
    filter.value === "OVERDUE"
      ? "em atraso"
      : filter.column.replaceAll("_", " ") + " = " + filter.value,
  );
  return [dates, ...(cuts.length > 0 ? cuts : ["sem filtros"])].join(" · ");
}
export function scopeLine({ evidence, trace }: Reading): string {
  const { fields, today, request, origins } = evidence;
  const intervals = [...new Set((origins ?? [request]).map((origin) => interval(origin, today)))];
  const filter = trace?.operation.filter;
  const order = trace?.operation.order;
  const tests = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=" };
  return [
    fields.map((field) => field.label).join(", "),
    ...intervals,
    ...(filter ? [filter.column + " " + tests[filter.test] + " " + filter.value] : []),
    ...(order?.limit
      ? [
          order.limit +
            (order.direction === "desc" ? " maiores" : " menores") +
            " por " +
            order.column,
        ]
      : []),
  ].join(" · ");
}
// Accept only noun phrases grounded in the visible metric and axis labels.
export function headline(raw: string | undefined, item: Evidence): string | undefined {
  if (!raw || !/^[\p{L} ]{1,90}$/u.test(raw)) return;
  const labels = [...item.fields, ...item.axes].map((field) =>
    field.label.toLocaleLowerCase("pt-BR"),
  );
  const words = raw.toLocaleLowerCase("pt-BR").trim().split(/\s+/u);
  const allowed = new Set([
    ...labels.flatMap((label) => label.split(/\s+/u)),
    "por",
    "e",
    "de",
    "do",
    "da",
    "em",
    "comparação",
  ]);
  if (
    words.every((word) => allowed.has(word)) &&
    item.fields.some((field) =>
      words.includes(field.label.toLocaleLowerCase("pt-BR").split(" ")[0]!),
    )
  )
    return raw.trim();
}
