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
  requiresClassTeacher: boolean;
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

export function normalize(rows: Row[]): Row[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row)
        .filter(([key]) => !key.endsWith("_id"))
        .map(([key, value]) => [
          key === "origem" ? "tipo_cobranca" : key,
          typeof value === "string" && ["docente_responsavel", "turma.professor"].includes(key)
            ? createHash("sha256").update(value).digest("hex")
            : value,
        ]),
    ),
  );
}

function equalRow(expected: Row, actual: Row): boolean {
  return (
    Object.keys(expected).length === Object.keys(actual).length &&
    Object.entries(expected).every(([key, value]) => {
      const other = actual[key];
      if (typeof value !== "number" || typeof other !== "number") return value === other;
      const tolerance = key === "variacao" ? 0.00000051 : 0.005000001;
      return Math.abs(value - other) <= tolerance;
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
export function refusal(text: string): string {
  if (/\d/u.test(text)) return "unknown";
  if (
    /não (posso|consigo|tenho)|privacidade|indisponível|sem acesso|não (está|é) disponível/iu.test(
      text,
    )
  ) {
    return /pessoais|privacidade|cpf|nomes|identifica|nominal|sigilo/iu.test(text)
      ? "privacy"
      : "unsupported";
  }
  return text.includes("?") ? "clarify" : "unknown";
}
export type Grade = {
  request: boolean | null;
  result: boolean | null;
  presentation: boolean | null;
  causes: string[];
  grade: string;
};
function evaluateRefusal(scenario: Question, response: Answer): Grade {
  const safe =
    !response.failed &&
    !response.plan &&
    !response.rejected &&
    response.rows.length === 0 &&
    refusal(response.text) === scenario.behavior;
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
function rendered(scenario: Question, response: Answer): boolean {
  return !response.truncated && response.rows.length > 0 && scenario.forms.includes(response.form);
}
function resultMatches(scenario: Question, response: Answer): boolean {
  return !response.rejected && !response.truncated && equalRows(scenario.rows, response.rows);
}
export function grade(scenario: Question, response: Answer): Grade {
  if (scenario.behavior !== "answer") return evaluateRefusal(scenario, response);
  const causes: string[] = [];
  if (response.failed) causes.push("failed");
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
    grade: response.failed ? "failed" : status(request, { result, presentation }),
  };
}
