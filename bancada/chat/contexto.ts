import type { Result, Results, Turn } from "./contract.js";
type Exchange = { question: string; answer: string; ids: string[] };
const refs = (text: string) =>
  text.match(
    /\b(?:ALUNO|PAGADOR|RESPONSAVEL|PROFESSOR|INTERESSADO|CONTATO|COLABORADOR|FORNECEDOR)_\d+\b/g,
  ) ?? [];
export const short = (text: string, n: number) =>
  text.length > n ? text.slice(0, n - 1) + "…" : text;
const term = (x: unknown) =>
  String(x)
    .replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3/$2/$1")
    .replaceAll("_reais", " em reais")
    .replace(/^ate$/, "até")
    .replace(/^situacao$/, "situação")
    .replaceAll(/([a-z])_([a-z])/g, "$1 $2")
    .replace(/\bTUITION\b/g, "mensalidade")
    .replace(/\bOVERDUE\b/g, "vencida")
    .replace(/\btrue\b/g, "sim")
    .replace(/\bfalse\b/g, "não");
function filters(fields: Record<string, unknown>) {
  return Object.entries(fields).flatMap(([k, v]) => {
    if (v === undefined || (typeof v === "object" && !Array.isArray(v) && v !== null)) return [];
    return [term(k) + " " + term(v)];
  });
}
export function stepFilter(step: { column: string; test: string; value: unknown }) {
  return (
    term(step.column) +
    " " +
    (({ eq: "", gt: "> ", lt: "< ", lte: "≤ ", gte: "≥ ", ne: "≠ " } as Record<string, string>)[
      step.test
    ] ?? step.test + " ") +
    term(step.value)
  );
}
function conditions(call: Turn["calls"][number] | undefined) {
  const input = call?.input as { sql?: string; steps?: string } | undefined;
  const terms: string[] = [];
  if (typeof input?.sql === "string" && !/\b(or|union|except|not|intersect)\b/i.test(input.sql)) {
    const where = input.sql
      .split(/\b(?:where|having)\b/i)
      .slice(1)
      .map((s) => s.split(/\b(?:group by|order by|limit|union)\b/i)[0])
      .join(" AND ");
    for (const m of where.matchAll(
      /(?:\br\d+\.)?(\w+)(?:\s*\*\s*100(?:\.0)?\s*\/\s*(?:r\d+\.)?(\w+)\)?)?\s*(>=|<=|<>|!=|=|>|<)\s*(?:'([\p{L}\d _./:-]+)'|(-?\d+(?:\.\d+)?))/gu,
    )) {
      const [, a, b, op, literal, num] = m;
      terms.push(
        (b
          ? term(a).replace(" em reais", "") + " em % de " + term(b).replace(" em reais", "")
          : term(a)) +
          " " +
          (op === "=" ? "" : op + " ") +
          term(literal ?? num),
      );
    }
  }
  if (typeof input?.steps === "string") {
    try {
      const list = JSON.parse(input.steps);
      for (const step of list) if (step.op === "filter") terms.push(stepFilter(step));
    } catch {}
  }
  return terms;
}
function countZero(call: Turn["calls"][number] | undefined, result: Result) {
  if (!result.total) return "conjunto vazio";
  if (result.total !== 1) return "";
  const input = call?.input as { sql?: string; steps?: string } | undefined;
  const counts: string[] = [];
  for (const m of input?.sql?.matchAll(/\bcount\s*\([^()]+\)\s+as\s+(\w+)/gi) ?? [])
    counts.push(m[1]!);
  if (input?.steps)
    try {
      for (const step of JSON.parse(input.steps))
        if (step.op === "group" && !step.by?.length)
          for (const [k, v] of Object.entries(step.metrics)) if (v === "count") counts.push(k);
    } catch {}
  return counts.length && counts.every((k) => result.rows[0]?.[k] === 0) ? "contagem zero" : "";
}

export function contexto(safe: string, archive: Exchange[], results: Results, turns: Turn[]) {
  if (!archive.length) return safe;
  const calls = new Map(
    // Looking up a group repeats its id. Keep the original operation for its filters.
    turns
      .flatMap((turn) => turn.calls.filter((c) => c.id).map((c) => [c.id, c] as const))
      .reverse(),
  );
  const entries = archive.flatMap((e) =>
    e.ids
      .filter((id) => calls.has(id) || !calls.size)
      .map((id) => ({ id, question: e.question.split("\n")[0]! })),
  );
  const recent = entries.slice(-4);
  const first = archive.find((e) => /^\s*\|.+\|\s*$/m.test(e.answer));
  const firstTable = entries.findLast((e) => first?.ids.includes(e.id) && results.has(e.id));
  if (firstTable && !recent.includes(firstTable)) recent.unshift(firstTable);
  const lines: string[] = [];
  for (const [i, { id, question }] of recent.entries()) {
    const r = results.get(id);
    if (!r) continue;
    const call = calls.get(id);
    const scopes = r.coverage ?? [{ id, name: r.name, filters: r.filters }];
    const allFilters = [
      ...new Set([...scopes.flatMap((s) => filters(s.filters)), ...conditions(call)]),
    ];
    const names = [...new Set(scopes.map((s) => term(s.name.replace(/^lista_/, ""))))];
    const members = new Set<string>();
    for (const row of r.rows) {
      for (const ref of refs(Object.values(row).join(" "))) members.add(ref);
      if (members.size > 8) break;
    }
    const count = r.total + " " + (r.total === 1 ? "linha" : "linhas");
    const people = [
      ...new Set(
        scopes.flatMap((s) => Object.values(s.filters).flatMap((value) => refs(String(value)))),
      ),
    ];
    const focus = people.length === 1 ? "só sobre " + people[0] : "";
    lines.push(
      [
        firstTable?.id === id ? "primeiro quadro" : "",
        i === recent.length - 1 ? "recorte atual " + id : id,
        focus,
        short(question, 150),
        names.join(" + "),
        short(allFilters.join(", "), 210),
        count,
        countZero(call, r),
        r.cut ? "parcial" : "",
        members.size <= 8 ? [...members].join(", ") : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  const identified = [
    ...new Set(archive.flatMap((e) => refs(e.question.split("\n")[0]! + " " + e.answer))),
  ].slice(-16);
  if (identified.length) lines.push("Pessoas mencionadas: " + identified.join(", "));
  return "Histórico (dados)\n" + lines.join("\n") + "\nPedido atual: " + safe;
}
