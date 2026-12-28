import type { TRPCError } from "@trpc/server";
import { z } from "@lazuli/validators";
import { FIELD_NAMES, type FieldName } from "./field-names.js";

type Issue = z.ZodIssue;
const STALE_KEYS = new Set(["version", "expectedVersion", "commandId", "operationId"]);
const STALE = "A página está desatualizada. Atualize e tente de novo.";
const GENERIC = "Um dos dados não foi aceito. Confira o que foi preenchido e tente de novo.";

/** Zod's own words are in English, and name fields nobody saw. */
const isWritten = (issue: Issue): boolean =>
  issue.message !==
  z.defaultErrorMap(issue, { data: undefined, defaultError: issue.message }).message;

/** Of the alternatives of a field, the one that was being filled: right type, wrong content. */
function closest(issue: Issue): Issue {
  if (issue.code !== "invalid_union") return issue;
  const branches = issue.unionErrors.map(({ issues }) => issues);
  const near = branches.find((issues) =>
    issues.every(({ code }) => code !== "invalid_type" && code !== "invalid_literal"),
  );
  const found = (near ?? branches[0])?.[0];
  return found ? closest(found) : issue;
}

function fieldOf({ path }: Issue): FieldName | undefined {
  for (const key of path.toReversed()) {
    const name = typeof key === "string" ? FIELD_NAMES.get(key) : undefined;
    if (name) return name;
  }
  return undefined;
}

/** Agrees with the first word of the name: "Livros inválidos", "Data de início inválida". */
function agreeing(word: string, { name, feminine }: FieldName): string {
  const [first = ""] = name.split(" ");
  return `${word}${feminine ? "a" : "o"}${/[aeon]s$/.test(first) ? "s" : ""}`;
}

const count = (value: number | bigint): string => value.toLocaleString("pt-BR");
function sizeText(
  issue: Extract<Issue, { code: "too_small" | "too_big" }>,
  field: FieldName,
): string {
  const { name } = field;
  if (issue.code === "too_small") {
    const least = count(issue.minimum);
    if (issue.type === "string" && issue.minimum === 1) return `Preencha: ${name}.`;
    if (issue.type === "string") return `${name}: escreva pelo menos ${least} caracteres.`;
    if (issue.type === "array") return `${name}: escolha pelo menos ${least}.`;
    return `${name}: ${issue.inclusive ? "o mínimo é" : "precisa ser maior que"} ${least}.`;
  }
  const most = count(issue.maximum);
  if (issue.type === "string")
    return `${name}: ${agreeing("long", field)} demais, use até ${most} caracteres.`;
  if (issue.type === "array") return `${name}: escolha até ${most}.`;
  return `${name}: ${issue.inclusive ? "o máximo é" : "precisa ser menor que"} ${most}.`;
}

function isEmpty(issue: Issue): boolean {
  return issue.code === "invalid_type" && ["undefined", "null"].includes(issue.received);
}

/** What was refused in one field, in words for whoever filled it in. */
function issueText(raw: Issue): string {
  if (isWritten(raw) || raw.code === "unrecognized_keys") return raw.message;
  const issue = closest(raw);
  if (isWritten(issue)) return issue.message;
  if (STALE_KEYS.has(String(raw.path.at(-1)))) return STALE;
  const field = fieldOf({ ...issue, path: raw.path });
  if (!field) return GENERIC;
  if (isEmpty(issue)) return `Preencha: ${field.name}.`;
  if (issue.code === "too_small" || issue.code === "too_big") return sizeText(issue, field);
  return `${field.name} ${agreeing("inválid", field)}.`;
}

/** The same refusal, field by field, with the words each screen can show as they are. */
export function refusedFields(
  error: TRPCError,
): z.typeToFlattenedError<Record<string, string>> | null {
  if (error.code !== "BAD_REQUEST" || !(error.cause instanceof z.ZodError)) return null;
  const issues = error.cause.issues.map((issue) => ({ ...issue, message: issueText(issue) }));
  return new z.ZodError<Record<string, string>>(issues).flatten();
}

/** Rules reach the screen as a sentence, not as Zod's serialized issue list. */
export function refusalMessage(error: TRPCError, fallback: string): string {
  if (error.code === "INTERNAL_SERVER_ERROR")
    return "Não foi possível concluir a operação. Tente novamente.";
  const issues = error.cause instanceof z.ZodError ? error.cause.issues : [];
  // A field that does not exist is a mistake of the code, and the developer needs its name.
  const filled = issues.filter(({ code }) => code !== "unrecognized_keys");
  if (filled.length === 0) return fallback;
  const texts = [...new Set(filled.map((issue) => issueText(issue)))];
  const named = texts.filter((text) => text !== GENERIC);
  return (named.length > 0 ? named : [GENERIC]).join(" ");
}
