import type { JsonValue } from "../catalog/definition.js";

function closedMonths(period: JsonValue, today: string): JsonValue {
  if (!period || typeof period !== "object" || Array.isArray(period)) return null;
  const { from, to } = period;
  if (typeof from !== "string" || typeof to !== "string") return null;
  const start = new Date(from);
  if (start.getUTCDate() !== 1) start.setUTCMonth(start.getUTCMonth() + 1, 1);
  const end = new Date(to < today ? to : today);
  if (to < today) end.setUTCDate(end.getUTCDate() + 1);
  end.setUTCDate(0);
  const month = (date: Date): string => date.toISOString().slice(0, "YYYY-MM".length);
  return start <= end ? { from: month(start), to: month(end) } : null;
}

type Input = Record<string, JsonValue>;
type Context = { question: string; today: string; resolve: (value: string) => Promise<JsonValue> };

function enrollmentBySchoolAxis({ period, expressions, measures, groupBy }: Input): boolean {
  return (
    !period &&
    !expressions &&
    Array.isArray(measures) &&
    measures.length === 1 &&
    measures[0] === "matricula.ativos" &&
    Array.isArray(groupBy) &&
    groupBy.length > 0 &&
    groupBy.every(
      (axis) => typeof axis === "string" && ["estagio", "trilha", "turma"].includes(axis),
    )
  );
}

function studentCount(input: Input): Input {
  const { sort } = input;
  const result: Input = { ...input, measures: ["aluno.total"] };
  if (input.facts) result.facts = ["aluno"];
  if (
    sort &&
    typeof sort === "object" &&
    !Array.isArray(sort) &&
    sort.column === "matricula.ativos"
  )
    result.sort = { ...sort, column: "aluno.total" };
  return result;
}

function schoolSemester(text: string): string | undefined {
  const names = text.match(/\b\d{4}\.[12]\b/gu) ?? [];
  if (names.length > 1) return;
  if (names[0]) return names[0];
  if (/\b(?:d?este semestre|neste semestre|semestre atual)\b/u.test(text)) return "semestre atual";
  return;
}

export async function alignQuestion(
  input: Input,
  { question, today, resolve }: Context,
): Promise<Input> {
  const text = question
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/\s+/gu, " ");
  if (
    enrollmentBySchoolAxis(input) &&
    /\bativos? (?:hoje )?por (?:estagio|trilha|turma)s?\b/u.test(text) &&
    !/matricul|inscrit|semestre|\d{4}/u.test(text)
  )
    return studentCount(input);
  if (!input.period || typeof input.period !== "object") return input;
  const semester = schoolSemester(text);
  if (!semester) return input;
  const period = await resolve(semester);
  return {
    ...input,
    period: /meses (?:completos|(?:ja )?encerrados)/u.test(text)
      ? closedMonths(period, today)
      : period,
  };
}
