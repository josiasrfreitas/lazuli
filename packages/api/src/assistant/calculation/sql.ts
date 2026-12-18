import { CalculationError, type CalculationCode } from "../codes.js";
import { limitedInside, limitRemoves, narrowsSubset, partialResult } from "./sql-subset.js";
import { sqlAdditive } from "./sql-additive.js";
import { civilDate } from "./dates.js";
import { copy } from "./lineage.js";
import type { Result, Row } from "../result.js";
import type { Coverage } from "../result.js";
import type { Input, SqlRequest } from "./contract.js";
import { coverage } from "./coverage.js";
import type { Output } from "./steps.js";
import { Workspace, type Outcome } from "./workspace.js";
import { sqlUnits } from "./units.js";
import { checkJoin } from "./sql-lineage.js";
import { sqlTotals } from "./sql-groups.js";
import { sqlInstallments } from "./sql-installments.js";
const hintLimit = 1500;
const unknownNames = [
  [/^Coluna inexistente/u, "calc_sql_unknown_column"],
  [/^Coluna ambígua/u, "calc_ambiguous_column"],
  [/^Tabela inexistente/u, "calc_sql_unknown_table"],
  [/^Função ausente/u, "calc_sql_unknown_function"],
] as const;
/** The worker answers in words. Only these fixed openings are read, never the rest of the hint. */
function sqlCode({ status, hint = "" }: Exclude<Outcome, { status: "ok" }>): CalculationCode {
  if (status !== "invalid") return `calc_sql_${status}`;
  return unknownNames.find(([opening]) => opening.test(hint))?.[1] ?? "calc_sql_invalid";
}
export async function runSql(
  input: Input,
  request: SqlRequest,
): Promise<{ output: Output; covered: Coverage[] }> {
  request = calendarInputs(request);
  const { tables, signal, sql } = request;
  const result = await new Workspace(tables, signal).query(sql.trim().replace(/;$/u, ""));
  const hints = {
    invalid: "Confira sintaxe, tabelas e colunas.",
    denied:
      "Use SELECT ou WITH com FROM e JOIN nos nomes exatos " +
      tables.map((table) => table.name).join(", ") +
      ". Não renumere. Use nomes sem acentos ou espaços, sem comentários ou comandos externos.",
    columns: "Use AS nome em cada expressão, sem espaços ou duplicatas.",
    limit: "Reduza as linhas ou colunas.",
    timeout: "Consulta longa. Agregue antes da junção.",
    load: "Reduza as colunas e use nomes simples.",
    partial: "Leia o recorte completo.",
  };
  if (result.status !== "ok")
    throw new CalculationError(
      sqlCode(result),
      (result.hint ?? hints[result.status]) +
        " " +
        tables
          .map(
            (table) =>
              table.name + "(" + table.columns.map((column) => column.name).join(",") + ")",
          )
          .join(" ")
          .slice(0, hintLimit),
    );
  if (result.truncated)
    throw new CalculationError(
      "calc_too_large",
      "Resultado grande demais. Agrupe ou restrinja o período.",
    );

  const projected = await checkJoin(request, result.rows);
  const { rows, columns: names } = result;
  const covered = coverage(input, { tables, engine: "sql", rows, groups: request.groups });
  const summary = await sqlTotals(request);
  const limited = await limitRemoves(request, rows.length);
  const included = await sqlInstallments(request, { rows, names });
  return {
    covered,
    output: {
      rows,
      names,
      included,
      partial: await partialResult(request, { rows, limited }),
      limited: limited || limitedInside(request) || tables.some((table) => table.limited),
      narrowed: narrowsSubset(request),
      omitInstallments: /\bfilter\s*\(/iu.test(sql),
      known: sqlUnits(sql, tables),
      descriptions: new Map(),
      groupKeys: summary.grouped ? names : [],
      grand: summary.grand,
      additive:
        projected.length > 0
          ? projected
          : sqlAdditive(request, { names, rows, grand: summary.grand }),
    },
  };
}

// SQLite otherwise treats an ISO timestamp with a timezone as UTC when deriving a date.
function calendarInputs(request: SqlRequest): SqlRequest {
  return { ...request, tables: request.tables.map((table) => withCivilDates(table)) };
}
function withCivilDates(table: Result): Result {
  const dates = table.columns.filter((column) => column.type === "date");
  if (dates.length === 0) return table;
  return {
    ...table,
    rows: table.rows.map((row) => {
      const out: Row = { ...row };
      for (const { name } of dates) {
        const value = out[name];
        if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/i.test(value))
          out[name] = civilDate(value);
      }
      return copy(row, out);
    }),
  };
}
