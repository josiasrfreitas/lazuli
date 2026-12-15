import { sqlUnits, label, type Units } from "./units.js";
import type { Calcular, Column, Engine, Result, Row } from "../chat/contract.js";
import { Workspace } from "./workspace.js";
import { steps, guide } from "./steps.js";

export function description(engine: Engine) {
  return (
    "Calcule apenas sobre resultados completos já lidos (ids em ordem, ex. [r1,r2]). Preserve unidades e filtros. Valores _reais já estão em reais. Não divida por 100. Mantenha o sufixo _reais em somas e médias. Apenas Cents ou _centavos estão em centavos. " +
    (engine === "sql"
      ? "SQLite SELECT ou WITH sobre r1, r2 etc. sem ponto e vírgula. Use AS nome para expressões, nomes únicos simples, aspas duplas em colunas com ponto. Use ROUND e 100.0 em divisões. Para juntar totais de populações diferentes agregue cada um antes de CROSS JOIN. Para pivot use SUM(CASE WHEN ... THEN ... ELSE 0 END)."
      : guide)
  );
}
export function schema(engine: Engine) {
  const key = engine === "sql" ? "sql" : "steps";
  return {
    type: "object",
    properties: {
      ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 10 },
      [key]: {
        type: "string",
        description:
          engine === "sql"
            ? "Consulta SELECT SQLite"
            : "Array JSON serializado de operações na ordem de execução.",
      },
    },
    required: ["ids", key],
    additionalProperties: false,
  } as const;
}
export function infer(rows: Row[], names: string[], base: Column[]): Column[] {
  return names.map((name) => {
    const old = base.find((c) => c.name === name);
    const value = rows.find((r) => r[name] != null)?.[name];
    const type =
      typeof value === "number"
        ? "number"
        : typeof value === "boolean"
          ? "boolean"
          : typeof value === "string"
            ? "text"
            : (old?.type ?? "text");
    return old && (old.type === type || (old.type === "date" && type === "text"))
      ? { ...old }
      : { name, type };
  });
}
export const calcular: Calcular = async (input, results, engine) => {
  const { ids } = input;
  if (!Array.isArray(ids) || !ids.length || ids.length > 10 || new Set(ids).size !== ids.length)
    throw Error("Informe ids uma vez cada, de r1 até o último resultado disponível.");
  const tables = ids.map((id): Result => {
    const t = typeof id === "string" && /^r[1-9]\d*$/u.test(id) ? results.get(id) : undefined;
    if (!t)
      throw Error(
        "Use somente ids presentes nesta conversa. Disponíveis: " + [...results.keys()].join(", "),
      );
    if (t.cut || t.total > t.rows.length)
      throw Error(
        id + " foi cortado. Refaça a leitura com filtros mais específicos ou use indicadores.",
      );
    return { ...t, name: id };
  });
  let known: Units;
  let rows: Row[],
    names: string[],
    descriptions = new Map<string, string>();
  if (engine === "sql") {
    if (typeof input.sql !== "string") throw Error("Informe sql com SELECT sobre os ids.");
    const result = await new Workspace(tables, "local").query(
      input.sql.trim().replace(/;$/u, ""),
      "local",
    );
    const hints = {
      invalid: "Confira sintaxe, tabelas e colunas.",
      denied:
        "Use um único SELECT ou WITH com FROM r1 (ou outro id informado), sem comentários ou comandos externos.",
      columns: "Use AS nome em cada expressão, sem espaços ou duplicatas.",
      limit: "Reduza as linhas ou colunas.",
      timeout: "Consulta longa. Agregue antes da junção.",
      load: "Reduza as colunas e use nomes simples.",
      partial: "Leia o recorte completo.",
    };
    if (result.status !== "ok")
      throw Error(
        hints[result.status] +
          " " +
          tables
            .map((t) => t.name + "(" + t.columns.map((c) => c.name).join(",") + ")")
            .join(" ")
            .slice(0, 1500),
      );
    if (result.truncated) throw Error("Resultado grande demais. Agrupe ou restrinja o período.");
    known = sqlUnits(input.sql, tables);
    rows = result.rows;
    names = result.columns;
  } else {
    ({ rows, names, descriptions, known } = steps(input.steps, tables));
  }
  const columns = infer(
    rows,
    names,
    tables.flatMap((t) => t.columns),
  );
  for (const c of columns) if (descriptions.has(c.name)) c.description = descriptions.get(c.name)!;
  return {
    name: "calcular",
    ...label(columns, rows, known),
    total: rows.length,
    cut: false,
    filters: {
      ...Object.fromEntries(tables.map((t) => [t.name, t.filters])),
      ...(descriptions.size ? { pivo: Object.fromEntries(descriptions) } : {}),
    },
  };
};
