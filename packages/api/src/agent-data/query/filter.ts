import { sql, type RawBuilder } from "kysely";
import type { Row } from "../../catalog/definition.js";
import type { FactScope } from "../semantic/facts/types.js";
import { dimensions } from "../semantic/dimensions.js";
import { canonical, type AxisFilter } from "./request.js";

export class AxisValueError extends Error {}
export function normalized(value: string | number): string {
  return String(value).trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

type Option = { value: string; label: string; aliases: string[] };
async function options(db: FactScope["db"], filter: AxisFilter, rows: Row[]): Promise<Option[]> {
  const axis = canonical(filter.column);
  const entries = rows.map((row) => String(row[filter.column]));
  if (axis === "turma") {
    const classes = await db
      .selectFrom("Class")
      .select(["id", "internal_code", "portal_class_name"])
      .where(sql<string>`id::text`, "=", sql<string>`any(${entries}::text[])`)
      .execute();
    return entries.map((value) => {
      const item = classes.find((c) => c.id === value);
      return {
        value,
        label: item?.portal_class_name ?? value,
        aliases: item ? [item.internal_code] : [],
      };
    });
  }
  if (["estagio", "estagio_turma", "estagio_destino"].includes(axis)) {
    const stages = await db
      .selectFrom("Stage")
      .select(["internal_code", "name"])
      .where("deleted_at", "is", null)
      .execute();
    return entries.map((value) => ({
      value,
      label: value,
      aliases: stages
        .filter((stage) => stage.internal_code === value || stage.name === value)
        .flatMap((stage) => [stage.internal_code, stage.name]),
    }));
  }
  return entries.map((value) => ({ value, label: value, aliases: [] }));
}

const MAX_OPTIONS = 20;
export async function predicate(
  db: FactScope["db"],
  filter: AxisFilter,
  expression: RawBuilder<string>,
  rows: Row[],
): Promise<RawBuilder<unknown>> {
  const choices = await options(db, filter, rows);
  const axis = dimensions.find((field) => field.name === canonical(filter.column))!;
  function invalid(): never {
    const labels = [...new Set(choices.map((choice) => choice.label))].sort().slice(0, MAX_OPTIONS);
    throw new AxisValueError(
      axis.label +
        " não identificado de forma única. " +
        (labels.length ? "Opções disponíveis: " + labels.join(", ") : "Sem valores neste recorte."),
    );
  }
  if (filter.operator === "between") {
    const [from, to] = filter.value.map(String);
    if (!from || !to || from > to || !choices.some(({ value }) => value >= from && value <= to))
      invalid();
    return sql`${expression} between ${from} and ${to}`;
  }
  const terms = Array.isArray(filter.value) ? filter.value : [filter.value];
  const values = terms.map((term) => {
    const matches = choices.filter(({ label, aliases }) =>
      [label, ...aliases].some((name) => normalized(name) === normalized(term)),
    );
    if (matches.length !== 1) invalid();
    return matches[0]!.value;
  });
  return sql`${expression} ${filter.operator === "not_in" ? sql`not in` : sql`in`} (${sql.join(values)})`;
}
