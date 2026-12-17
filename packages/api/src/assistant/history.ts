import type { ModelMessage } from "ai";
import type { Result, Results } from "./result.js";
import type { Input } from "./calculation/contract.js";
type Step = {
  op: string;
  column: string;
  test: string;
  value: unknown;
  by?: string[];
  metrics?: Record<string, string>;
};
function steps(raw: string): Step[] {
  return JSON.parse(raw) as Step[];
}
export type Exchange = {
  calls: Map<string, Input>;
  question: string;
  answer: string;
  table: string | undefined;
  ids: string[];
};
const refs = (text: string) =>
  text.match(
    /\b(?:ALUNO|PAGADOR|RESPONSAVEL|PROFESSOR|INTERESSADO|CONTATO|COLABORADOR|FORNECEDOR)_\d+\b/g,
  ) ?? [];
const short = (text: string, n: number) => (text.length > n ? text.slice(0, n - 1) + "…" : text);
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
function conditions(call: Input | undefined) {
  const input = call as { sql?: string; steps?: string } | undefined;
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
      const list = steps(input.steps);
      for (const step of list)
        if (step.op === "filter")
          terms.push(
            term(step.column) +
              " " +
              ((
                { eq: "", gt: "> ", lt: "< ", lte: "≤ ", gte: "≥ ", ne: "≠ " } as Record<
                  string,
                  string
                >
              )[step.test] ?? step.test + " ") +
              term(step.value),
          );
    } catch {
      /* Unreadable steps do not describe a filter. */
    }
  }
  return terms;
}
function countZero(call: Input | undefined, result: Result) {
  if (!result.total) return "conjunto vazio";
  if (result.total !== 1) return "";
  const input = call as { sql?: string; steps?: string } | undefined;
  const counts: string[] = [];
  for (const m of input?.sql?.matchAll(/\bcount\s*\([^()]+\)\s+as\s+(\w+)/gi) ?? [])
    counts.push(m[1]!);
  if (input?.steps)
    try {
      for (const step of steps(input.steps))
        if (step.op === "group" && !step.by?.length)
          for (const [k, v] of Object.entries(step.metrics ?? {}))
            if (v === "count") counts.push(k);
    } catch {
      /* Unreadable steps do not describe a filter. */
    }
  return counts.length && counts.every((k) => result.rows[0]?.[k] === 0) ? "contagem zero" : "";
}

export function context(safe: string, archive: Exchange[], results: Results) {
  if (!archive.length) return safe;
  const calls = new Map(archive.flatMap((entry) => [...entry.calls]));
  const entries = archive.flatMap((e) =>
    e.ids
      .filter((id) => calls.has(id) || !calls.size)
      .map((id) => ({ id, question: e.question.split("\n")[0]! })),
  );
  const recent = entries.slice(-4);
  const first = archive.find((e) => e.table);
  const firstTable = entries.findLast((e) => first?.table === e.id && results.has(e.id));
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

export type History = { messages: ModelMessage[]; archive: Exchange[] };
export function compact(
  history: ModelMessage[],
  archive: Exchange[],
  results: Results,
): ModelMessage[] {
  if (archive.length >= 3 && JSON.stringify(history).length > 32000) {
    const latest = history.findLastIndex((m) => m.role === "user");
    const recent = history.splice(latest);
    history.length = 0;
    for (const entry of archive.slice(0, -1)) {
      const index = entry.ids.map((id) => {
        const r = results.get(id)!;
        const fields = r.columns.map((c) => c.name).join(",");
        const filters =
          r.name === "calcular" ? Object.keys(r.filters).join(",") : JSON.stringify(r.filters);
        return [id, r.name, filters, r.total, r.cut ? "incompleto" : "", fields]
          .filter((x) => x !== "")
          .join(" ");
      });
      history.push(
        { role: "user", content: entry.question },
        { role: "assistant", content: [entry.answer.slice(0, 1500), ...index].join("\n") },
      );
    }
    history.push(...recent);
  }

  return history;
}
