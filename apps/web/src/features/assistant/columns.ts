import type { AssistantCell as Cell, AssistantColumn as Column } from "@lazuli/api";

import { formatValue } from "../catalog-blocks/format";
import type { ColumnType } from "../catalog-blocks/spec";

/*
 * How a result's columns read on the screen. The server names the columns of its lists and their
 * codes, so a new list needs nothing here. A column a calculation created (`atraso_reais`) comes
 * without a label and is read from its own name: its words, with accents, in sentence case.
 */

export type Shown = { name: string; label: string; kind: ColumnType | "boolean" };

/** Spelling only. What a column means is the server's to say. */
const ACCENTS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    beneficiarios: "beneficiários",
    competencia: "competência",
    confirmacao: "confirmação",
    correcao: "correção",
    diferenca: "diferença",
    estagio: "estágio",
    frequencia: "frequência",
    historico: "histórico",
    horario: "horário",
    horarios: "horários",
    inicio: "início",
    intervencao: "intervenção",
    liquido: "líquido",
    matricula: "matrícula",
    matriculas: "matrículas",
    media: "média",
    mes: "mês",
    metodo: "método",
    minimo: "mínimo",
    maximo: "máximo",
    nivel: "nível",
    numero: "número",
    ocorrencia: "ocorrência",
    ocupacao: "ocupação",
    participacao: "participação",
    pendencia: "pendência",
    periodo: "período",
    presencas: "presenças",
    quitacao: "quitação",
    rematricula: "rematrícula",
    reposicao: "reposição",
    reposicoes: "reposições",
    responsavel: "responsável",
    saida: "saída",
    situacao: "situação",
    substituicao: "substituição",
    titulo: "título",
    ultima: "última",
    ultimo: "último",
    usuario: "usuário",
    variacao: "variação",
  }),
);

const MONEY = /_reais$/iu;
const CENTS = /_centavos$|Cents$/u;
const SUFFIX = /_reais$|_centavos$|Cents$/iu;
/** A join keeps the result's id in front of a repeated name (`r2_aluno`). */
const JOINED = /^r\d+_/u;
const MONTH = /^\d{4}-\d{2}$/u;
const CENTS_PER_REAL = 100;
const PERCENT = 100;
const ABSENT = "—";

export function columnLabel(name: string): string {
  const key = name.replace(JOINED, "").replace(SUFFIX, "");
  const words = key
    .split("_")
    .filter((word) => word.length > 0)
    .map((word) => ACCENTS.get(word) ?? word)
    .join(" ");
  return words.charAt(0).toLocaleUpperCase("pt-BR") + words.slice(1);
}

const UNIT_KINDS: ReadonlyMap<string, "money" | "percent"> = new Map([
  ["reais", "money"],
  ["centavos", "money"],
  ["%", "percent"],
  ["ratio", "percent"],
  ["percent", "percent"],
]);

function numberKind({ name, unit }: Column): "money" | "percent" | "number" {
  const known = unit ? UNIT_KINDS.get(unit) : undefined;
  if (known) return known;
  return MONEY.test(name) || CENTS.test(name) ? "money" : "number";
}

function kindOf(column: Column): Shown["kind"] {
  if (column.type === "number") return numberKind(column);
  if (column.type !== "text") return column.type;
  return column.unit === "month" || column.name === "mes" ? "date" : "category";
}

/** The server's label, or the column's own name read aloud. A pivot is labelled by its month. */
function labelOf({ name, label }: Column): string {
  if (label === undefined) return columnLabel(name);
  return MONTH.test(label) ? formatValue({ value: label, type: "date" }) : label;
}

export function present(column: Column): Shown {
  return { name: column.name, label: labelOf(column), kind: kindOf(column) };
}

/** Columns as headings; a label that repeats gains its order, so no two headings are the same. */
export function presentAll(columns: readonly Column[]): Shown[] {
  const seen = new Map<string, number>();
  return columns.map((column) => {
    const shown = present(column);
    const count = (seen.get(shown.label) ?? 0) + 1;
    seen.set(shown.label, count);
    return count === 1 ? shown : { ...shown, label: `${shown.label} (${String(count)})` };
  });
}

/** The number as the screen's unit counts it: cents become reais, a share becomes a percent. */
export function amount(value: Cell | undefined, column: Column): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (column.unit === "centavos" || CENTS.test(column.name)) return value / CENTS_PER_REAL;
  return column.unit === "ratio" ? value * PERCENT : value;
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/** A number in the shown unit, with cents: a total must match the table beside it. */
export function formatAmount({ value, type }: Parameters<typeof formatValue>[0]): string {
  if (typeof value === "number" && type === "money") return money.format(value);
  if (typeof value === "number" && type === "number") return decimal.format(value);
  return formatValue({ value, type });
}

function formatText(value: string, column: Column): string {
  if (value === "") return ABSENT;
  if (kindOf(column) === "date" || MONTH.test(value)) return formatValue({ value, type: "date" });
  const { values } = column;
  return values && Object.hasOwn(values, value) ? (values[value] ?? value) : value;
}

export function formatCell(value: Cell | undefined, column: Column): string {
  if (value === null || value === undefined) return ABSENT;
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "string") return formatText(value, column);
  return formatAmount({ value: amount(value, column), type: numberKind(column) });
}

export function isNumeric(column: Column): boolean {
  return column.type === "number";
}
