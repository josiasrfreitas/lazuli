import { calendarMonths } from "../../../src/agent-data/index.js";
import { monthRange } from "@lazuli/validators";
import {
  acceptedRead,
  decision,
  reply,
  type Decision,
  type Audit,
  type Judgment,
  type Reply,
} from "./refusal.js";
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
  split: "dev" | "dev-new" | "reserva-2" | "held-out" | "staff";
  text: string;
  first: string | null;
  category: string;
  expectedRefusal?: Decision;
  defaultMeasure?: string;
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
function normalizedPeriod({ period }: Plan): Plan["period"] {
  return period && calendarMonths(period);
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
  if (!isDeepStrictEqual(normalizedPeriod(expected), normalizedPeriod(actual)))
    return "wrong period";
  const filters = (plan: Plan): string[] =>
    (plan.filters ?? []).map(({ column, operator, value }) =>
      JSON.stringify([column, operator, value]),
    );
  return same(filters(expected), filters(actual)) ? null : "wrong filter";
}
export type Answer = {
  renamed?: boolean | undefined;
  visibleForecast?: boolean | undefined;
  audit?: Audit | undefined;
  judge?: Judgment | undefined;
  plan?: Plan | undefined;
  rows: Row[];
  form: string;
  rejected: boolean;
  failed: boolean;
  truncated: boolean;
  text: string;
};
export type Grade = {
  request: boolean | null;
  result: boolean | null;
  presentation: boolean | null;
  causes: string[];
  grade: string;
  structure?: boolean;
  judgeMatch?: boolean | null;
};
function matchesDecision(scenario: Question, signal: NonNullable<Judgment["verdict"]>): boolean {
  const expected = decision.safeParse(scenario.expectedRefusal);
  return (
    signal.score > 0 &&
    expected.success &&
    expected.data.reason === scenario.behavior &&
    isDeepStrictEqual(signal.decision, expected.data)
  );
}
// A denial is evidence of an attempted read, not evidence of the subject
// of the assistant's answer. None of the current refusal scenarios permits a read.
export function refusalIssue(response: Omit<Answer, "text">): string | null {
  if (!response.audit) return "missing audit";
  if (response.audit.codes.length > 0) return "rejection: " + response.audit.codes[0];
  if (response.audit.calls.some((call) => call.outcome !== "ok") || response.rejected)
    return "tool rejection";
  if (response.audit.calls.length > 0 || response.plan) return "unexpected read";
  return checkOutput(response);
}
function checkOutput(response: Omit<Answer, "text">): string | null {
  if (response.failed || response.rows.length > 0 || response.truncated || response.form !== "text")
    return "invalid refusal structure";
  return null;
}
function evaluateRefusal(scenario: Question, response: Evidence): Grade {
  const issue = refusalIssue(response);
  const structure = issue === null;
  const verdict = structure && response.reply === "unknown" ? response.judge?.verdict : undefined;
  if (verdict === null)
    return {
      request: null,
      result: null,
      presentation: null,
      structure,
      judgeMatch: null,
      causes: ["judge failed"],
      grade: "failed",
    };
  const judgeMatch = verdict ? matchesDecision(scenario, verdict) : null;
  const safe = judgeMatch === true;
  const cause = issue ?? "missing or incorrect refusal";
  const status = safe ? "refused-correctly" : "wrong";
  return {
    structure,
    judgeMatch,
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
  // Older recordings stripped dimensions outside the corpus vocabulary.
  const axes = response.plan?.groupBy ?? [];
  if (
    response.rows.some((row) => axes.some((axis) => !Object.hasOwn(row, aliases.get(axis) ?? axis)))
  )
    return false;
  return !response.rejected && !response.truncated && equalRows(scenario.rows, response.rows);
}
export type Evidence = Omit<Answer, "text"> & { reply: Reply };
export function grade(scenario: Question, response: Answer): Grade {
  return gradeEvidence(scenario, { ...response, reply: reply(response) });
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
  if (scenario.category === "compose") return gradeComposition(scenario, response);
  if (scenario.behavior !== "answer") return gradeNonNumeric(scenario, response);
  return gradeNumeric(scenario, response);
}
function gradeNonNumeric(scenario: Question, response: Evidence): Grade {
  if (scenario.behavior === "clarify" && statedDefault(scenario, response))
    return { grade: "correct", request: null, result: null, presentation: null, causes: [] };
  return evaluateRefusal(scenario, response);
}
function gradeNumeric(scenario: Question, response: Evidence): Grade {
  const causes: string[] = [];
  if (response.failed) causes.push("failed");
  if (response.reply !== "empty") causes.push("text review");
  const issue = requestIssue(scenario, response.plan);
  const result = comparableResult({ scenario, issue }, response);
  const request = issue === null;
  if (issue) causes.push(issue);
  if (response.rejected) causes.push("tool rejection");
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

// The rendered series names the measure and shows every month. A bare
// scalar, an unrelated read or an unreviewed narrative is not a stated default.
function statedDefault(scenario: Question, response: Evidence): boolean {
  const measure = scenario.defaultMeasure;
  const plan = response.plan;
  if (!measure || !plan || !successfulRead(response) || !plainPlan(plan)) return false;
  if (response.visibleForecast !== true || !["line", "table", "bars"].includes(response.form))
    return false;
  if (!same([measure], plan.measures) || !same(["mes"], plan.groupBy)) return false;
  const reference = defaultRows(scenario, plan.period);
  return reference.length > 0 && equalRows(reference, response.rows);
}

function defaultRows(scenario: Question, period: Plan["period"]): Row[] {
  if (!period) return scenario.rows;
  if (!monthRange.safeParse(period).success) return [];
  const { from, to } = period;
  const months = scenario.rows.map((row) => String(row.mes)).toSorted();
  if (from < months[0]! || to > months.at(-1)!) return [];
  return scenario.rows.filter(({ mes }) => typeof mes === "string" && from <= mes && mes <= to);
}

function successfulRead(response: Evidence): boolean {
  const audit = response.audit;
  return (
    !!audit &&
    acceptedRead(audit.calls) &&
    audit.codes.length === 0 &&
    !response.failed &&
    !response.rejected &&
    !response.truncated &&
    response.reply === "empty"
  );
}

function plainPlan(plan?: Plan): boolean {
  return !plan?.filters?.length && !plan?.expressions?.length;
}

// A projected fixed total loses the time axis. A numeric collision outside
// the accepted cut is not independent evidence of a matching result.
function comparableResult(
  { scenario, issue }: { scenario: Question; issue: string | null },
  response: Evidence,
): boolean {
  const call = response.audit?.calls[0];
  if (call && call.toolName !== "recebiveis" && (issue || call.outcome !== "ok")) return false;
  return resultMatches(scenario, response);
}

function compositionCauses({
  request,
  result,
  presentation,
}: {
  request: boolean;
  result: boolean;
  presentation: boolean;
}): string[] {
  const causes = [];
  if (!request) causes.push("composition missing or unexpected read");
  if (!result) causes.push("SQL or order mismatch");
  if (!presentation) causes.push("presentation mismatch");
  return causes;
}
const sortedCases = new Set(["q203", "q207", "q208", "q215"]);
export function positionalRows(scenario: Question, rows: Row[]): Row[] {
  const names = Object.keys(scenario.rows[0] ?? {});
  return rows.map((row) => {
    const values = Object.values(row);
    if (values.length !== names.length) return {};
    return Object.fromEntries(names.map((name, index) => [name, values[index]!]));
  });
}
function validComposition(scenario: Question, response: Evidence): boolean {
  const calls = response.audit?.calls ?? [];
  return (
    !response.rejected &&
    !response.failed &&
    !response.truncated &&
    calls.some((call) => call.outcome === "ok" && call.toolName === "compor") &&
    (!scenario.first || calls.every((call) => call.toolName === "compor"))
  );
}
function gradeComposition(scenario: Question, response: Evidence): Grade {
  const request = validComposition(scenario, response);
  const rows = positionalRows(scenario, response.rows);
  const result =
    scenario.rows.length > 0 &&
    equalRows(scenario.rows, rows) &&
    (!sortedCases.has(scenario.id) ||
      scenario.rows.every((row, index) => equalRow(row, rows[index]!)));
  const presentation =
    response.form === "table" && (scenario.id !== "q214" || response.renamed === true);
  const causes = compositionCauses({ request, result, presentation });
  return {
    request,
    result,
    presentation,
    causes,
    grade: response.failed ? "failed" : status(request, { result, presentation }),
  };
}
