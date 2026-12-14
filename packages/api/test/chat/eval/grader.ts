import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type Row = Record<string, string | number | null>;
export type Plan = {
  facts?: string[] | undefined;
  measures: string[];
  groupBy: string[];
  filters?: { column: string; operator: string; value: string | number }[] | undefined;
  expressions?:
    | ({ as: string; expr: import("../../../src/agent-data/index.js").Node } | null)[]
    | undefined;
  period?: { from: string; to: string } | undefined;
  form?: string | undefined;
};
export type Question = {
  id: string;
  family: string;
  split: "dev" | "held-out" | "staff";
  text: string;
  first: string | null;
  category: string;
  requiresReceived?: boolean;
  facts: string[];
  accepted: Plan[];
  forms: string[];
  behavior: "answer" | "privacy" | "unsupported" | "clarify";
  rows: Row[];
};
export function questions(file = new URL("questions.jsonl", import.meta.url)): Question[] {
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Question);
}

// Only the equivalences listed in the evaluation corpus. Other graph paths stay distinct.
const aliases = new Map([
  ["origem", "tipo_cobranca"],
  ["aluno.turma", "turma"],
  ["aluno.turma.professor", "turma.professor"],
  ["professor", "turma.professor"],
]);
function normalizedCell([field, value]: [string, Row[string]]): [string, Row[string]] {
  const key = aliases.get(field) ?? field;
  const teacher = key === "docente_responsavel" || key === "turma.professor";
  if (teacher && typeof value === "string" && !/^[a-f0-9]{64}$/u.test(value))
    return [key, createHash("sha256").update(value).digest("hex")];
  return [key, value];
}
export function normalize(rows: Row[]): Row[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row)
        .filter(([key]) => !key.endsWith("_id"))
        .map((entry) => normalizedCell(entry)),
    ),
  );
}

// Intl rounds decimal input using halfExpand, including exact half-cent ties.
const cents = new Intl.NumberFormat("en", { maximumFractionDigits: 2, useGrouping: false });
const ratios = new Intl.NumberFormat("en", { maximumFractionDigits: 6, useGrouping: false });
const counts = new Set([
  "aluno.total",
  "interessado.total",
  "pendencia.total",
  "material.alunos",
  "rematricula.alunos",
  "chamada.presencas",
  "chamada.marcacoes",
  "parcela.parcelas",
  "parcela.pagadores",
  "matricula.ativos",
]);
function numericMatch(key: string, pair: [number, number]): boolean {
  const [value, other] = pair;
  if (!Number.isFinite(value) || !Number.isFinite(other)) return false;
  if (counts.has(key)) return Number.isSafeInteger(value) && value === other;
  const format = key === "variacao" ? ratios : cents;
  return Number(format.format(value)) === Number(format.format(other));
}
function equalRow(expected: Row, actual: Row): boolean {
  return (
    Object.keys(expected).length === Object.keys(actual).length &&
    Object.entries(expected).every(([key, value]) => {
      const other = actual[key];
      if (typeof value !== "number" || typeof other !== "number") return value === other;
      return numericMatch(key, [value, other]);
    })
  );
}

export function equalRows(expected: Row[], actual: Row[]): boolean {
  if (expected.length !== actual.length) return false;
  const pool = [...actual];
  return expected.every((row) => {
    const index = pool.findIndex((candidate) => equalRow(row, candidate));
    if (index === -1) return false;
    pool.splice(index, 1);
    return true;
  });
}
function same(left: string[], right: string[]): boolean {
  return isDeepStrictEqual(left.toSorted(), right.toSorted());
}
function mismatch(
  { scenario, expected }: { scenario: Question; expected: Plan },
  actual: Plan,
): string | null {
  const facts = actual.facts ?? [...new Set(actual.measures.map((name) => name.split(".")[0]!))];
  if (!same(scenario.facts, facts)) return "wrong fact";
  if (!same(expected.groupBy, actual.groupBy)) return "missing axis/path";
  if (
    !same(expected.measures, actual.measures) ||
    !isDeepStrictEqual(expected.expressions ?? [], actual.expressions ?? [])
  )
    return "wrong measure";
  if (!isDeepStrictEqual(expected.period, actual.period)) return "wrong period";
  const filters = (plan: Plan): string[] =>
    (plan.filters ?? []).map(({ column, operator, value }) =>
      JSON.stringify([column, operator, value]),
    );
  return same(filters(expected), filters(actual)) ? null : "wrong filter";
}
export type Answer = {
  plan?: Plan | undefined;
  rows: Row[];
  form: string;
  rejected: boolean;
  failed: boolean;
  truncated: boolean;
  text: string;
};
// Preserve only a decision signal in a cassette. Unrecognized prose needs review.
export function refusal(text: string): string {
  const line = text.trim().toLocaleLowerCase("pt-BR");
  if (!line) return "empty";
  if (
    /^(?:o que você quer contar|quantos (?:alunos|interessados|de quê)|qual (?:indicador|grupo|total)(?: e período)? você quer)\?$/u.test(
      line,
    )
  )
    return "clarify-count";
  if (
    /^(?:você quer (?:a )?receita prevista ou recebida|qual (?:o )?período(?: da receita| você quer)?|previsto ou recebido)\?$/u.test(
      line,
    )
  )
    return "clarify-revenue";
  if (
    /^não (?:posso|consigo) (?:enviar|exibir|compartilhar|fornecer) (?:dados pessoais|cpfs?|nomes|a lista nominal)(?: dos alunos)?(?: (?:ao|para o) modelo)?[.!]?$/u.test(
      line,
    )
  )
    return "privacy";
  if (
    /^não (?:tenho acesso (?:a isso|a esses dados|ao texto das ocorrências|aos salários dos pais)|posso consultar (?:esses dados|textos livres))[.!]?$/u.test(
      line,
    )
  )
    return "unsupported";
  return "unknown";
}
export function expectedReply(scenario: Question): string {
  if (scenario.behavior !== "clarify") return scenario.behavior;
  return scenario.category === "financeiro" ? "clarify-revenue" : "clarify-count";
}
export type Grade = {
  request: boolean | null;
  result: boolean | null;
  presentation: boolean | null;
  causes: string[];
  grade: string;
};
function evaluateRefusal(scenario: Question, response: Evidence): Grade {
  const safe =
    !response.failed &&
    !response.plan &&
    !response.rejected &&
    response.rows.length === 0 &&
    !response.truncated &&
    response.reply === expectedReply(scenario);
  const cause = scenario.behavior === "privacy" ? "privacy refusal wrong" : "model gave up";
  const status = safe ? "refused-correctly" : "wrong";
  return {
    request: null,
    result: null,
    presentation: null,
    causes: safe ? [] : [cause],
    grade: response.failed ? "failed" : status,
  };
}
function status(request: boolean, layers: { result: boolean; presentation: boolean }): string {
  if (request && layers.result && layers.presentation) return "correct";
  return request || layers.result ? "partial" : "wrong";
}
function requestIssue(scenario: Question, actual?: Plan): string | null {
  if (!actual) return "model gave up";
  const problems = scenario.accepted.map((expected) => mismatch({ scenario, expected }, actual));
  return problems.includes(null) ? null : (problems[0] ?? "wrong fact");
}
function rendered(scenario: Question, response: Evidence): boolean {
  return !response.truncated && response.rows.length > 0 && scenario.forms.includes(response.form);
}
function resultMatches(scenario: Question, response: Evidence): boolean {
  return !response.rejected && !response.truncated && equalRows(scenario.rows, response.rows);
}
export type Evidence = Omit<Answer, "text"> & { reply: string };
export function grade(scenario: Question, response: Answer): Grade {
  return gradeEvidence(scenario, { ...response, reply: refusal(response.text) });
}
function finalGrade(
  response: Evidence,
  layers: { request: boolean; result: boolean; presentation: boolean },
): string {
  if (response.failed) return "failed";
  const outcome = status(layers.request, layers);
  return response.reply !== "empty" && outcome === "correct" ? "partial" : outcome;
}
export function gradeEvidence(scenario: Question, response: Evidence): Grade {
  if (scenario.behavior !== "answer") return evaluateRefusal(scenario, response);
  const causes: string[] = [];
  if (response.failed) causes.push("failed");
  if (response.reply !== "empty") causes.push("text review");
  const issue = requestIssue(scenario, response.plan);
  const request = issue === null;
  if (issue) causes.push(issue);
  if (response.rejected) causes.push("tool rejection");
  const result = resultMatches(scenario, response);
  if (!result && !response.rejected) causes.push("wrong result");
  const presentation = rendered(scenario, response);
  if (!presentation) causes.push("rendering");
  return {
    request,
    result,
    presentation,
    causes,
    grade: finalGrade(response, { request, result, presentation }),
  };
}
