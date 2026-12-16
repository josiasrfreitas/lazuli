import { Busy } from "./slots.js";
import { checkJoin } from "./lineage.js";
import { sqlTotals, displayGroups } from "./groups.js";
import { sqlInstallments } from "./installments.js";
import { coverage, OutOfScope, source } from "./coverage.js";
import { sqlUnits, label, type Units } from "./units.js";
import type { Column, Result, Row } from "../result.js";
import type { Calculate, Engine } from "./contract.js";
import { Workspace } from "./workspace.js";
import { steps, guide } from "./steps.js";

const both = (engine: Engine) => engine !== "sql" && engine !== "steps";
export function description(engine: Engine) {
  const common =
    "Calcule nas linhas completas dos ids lidos. Confira recorte e unidade. _reais já é R$, nunca divida por 100. Preserve sufixos. ";
  const closed =
    'steps é texto com array JSON ordenado a partir de ids[0]. Filtro test eq/ne/in/contains/gt/gte/lt/lte. Ex.: [{"op":"filter","column":"saldo_reais","test":"gt","value":0},{"op":"group","by":["turma"],"metrics":{"n":"distinct:aluno","total_reais":"sum:saldo_reais"}},{"op":"sort","column":"total_reais","direction":"desc","limit":5}]. Para cruzar, ids ["r4","r7"]: [{"op":"join","right":"r7","by":["aluno"]}].';
  const sql =
    'sql é SELECT SQLite usando exatamente os ids, sem renumerar ou comentar. Nomeie expressões com AS sem espaços ou acentos e use 100.0 nas divisões. Ex.: SELECT mes, SUM(valor_reais) AS total_reais FROM r8 GROUP BY mes para ids ["r8"].';
  if (!both(engine)) return common + (engine === "sql" ? sql : closed);
  return (
    common +
    "Prefira motor steps. Use motor sql se os passos não cobrem tudo ou falharam duas vezes. " +
    closed +
    " " +
    sql
  );
}
export function schema(engine: Engine) {
  const ids = { type: "array", items: { type: "string" }, minItems: 1, maxItems: 10 };
  const steps = { type: "string", description: "Array de passos em texto JSON." };
  const sql = { type: "string", description: "SELECT SQLite." };
  return {
    type: "object",
    properties: both(engine)
      ? {
          ids,
          motor: { type: "string", enum: ["steps", "sql"] },
          steps,
          sql,
          motivo: {
            type: "string",
            description: "O que os passos não cobrem ou quais duas tentativas falharam.",
          },
        }
      : { ids, [engine]: engine === "sql" ? sql : steps },
    required: ["ids", both(engine) ? "motor" : engine],
    additionalProperties: false,
  };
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
export const calculate: Calculate = async (input, results, engine, groups, signal) => {
  signal?.throwIfAborted();
  const selected = both(engine) ? input.motor : engine;
  if (selected !== "steps" && selected !== "sql")
    throw Error("Escolha motor steps ou sql. Comece por steps.");
  const permitted = ["ids", selected, ...(both(engine) ? ["motor", "motivo"] : [])];
  const extra = Object.keys(input).filter((k) => !permitted.includes(k));
  if (extra.length)
    throw Error(
      "Campo não aplicado: " + extra.join(", ") + ". Passe os filtros dentro de " + selected + ".",
    );
  try {
    return await execute(input, results, selected, groups, signal);
  } catch (error) {
    if (signal?.aborted || error instanceof Busy || error instanceof OutOfScope) throw error;
    const message = error instanceof Error ? error.message : "Falha de cálculo.";
    if (!both(engine) || message.includes("foi cortado") || message.includes("ids presentes"))
      throw error;
    if (selected === "steps")
      throw Error(
        message +
          " Corrija steps. Se a operação não couber ou já falhou duas vezes, use motor sql. " +
          guide,
      );
    throw Error(message + " Corrija o SELECT ou use motor steps com os mesmos ids.");
  }
};
const execute: Calculate = async (input, results, engine, groups, signal) => {
  signal?.throwIfAborted();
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
    return { ...t, name: id, coverage: source(t, id) };
  });
  if (engine === "steps") input = { ...input, steps: intersect(input.steps, tables, groups) };
  else if (typeof input.sql === "string" && /GRUPO_\d+/i.test(input.sql))
    throw Error("Para recortar um grupo use steps filter com test eq sobre o resultado anterior.");
  let covered = coverage(input, tables, engine);
  let grand: Row | undefined;
  let groupKeys: string[] = [];
  let included: string[] | undefined;
  let known: Units;
  let rows: Row[],
    names: string[],
    descriptions = new Map<string, string>();
  if (engine === "sql") {
    if (typeof input.sql !== "string") throw Error("Informe sql com SELECT sobre os ids.");
    const result = await new Workspace(tables, signal).query(input.sql.trim().replace(/;$/u, ""));
    const hints = {
      invalid: "Confira sintaxe, tabelas e colunas.",
      denied:
        "Use SELECT ou WITH com FROM e JOIN nos nomes exatos " +
        ids.join(", ") +
        ". Não renumere. Use nomes sem acentos ou espaços, sem comentários ou comandos externos.",
      columns: "Use AS nome em cada expressão, sem espaços ou duplicatas.",
      limit: "Reduza as linhas ou colunas.",
      timeout: "Consulta longa. Agregue antes da junção.",
      load: "Reduza as colunas e use nomes simples.",
      partial: "Leia o recorte completo.",
    };
    if (result.status !== "ok")
      throw Error(
        (result.hint ?? hints[result.status]) +
          " " +
          tables
            .map((t) => t.name + "(" + t.columns.map((c) => c.name).join(",") + ")")
            .join(" ")
            .slice(0, 1500),
      );
    if (result.truncated) throw Error("Resultado grande demais. Agrupe ou restrinja o período.");
    await checkJoin(input.sql, tables, signal);
    known = sqlUnits(input.sql, tables);
    rows = result.rows;
    covered = coverage(input, tables, engine, rows);
    names = result.columns;
    const summary = await sqlTotals(input.sql, tables, signal);
    if (summary.grouped) groupKeys = names;
    grand = summary.grand;
    included = await sqlInstallments(input.sql, tables, rows, names, signal);
  } else {
    ({ rows, names, descriptions, known, included, grand, groupKeys } = steps(input.steps, tables));
  }
  const columns = infer(
    rows,
    names,
    tables.flatMap((t) => t.columns),
  );
  for (const c of columns) if (descriptions.has(c.name)) c.description = descriptions.get(c.name)!;
  const labeled = label(
    columns,
    displayGroups(
      rows,
      groupKeys.filter((k) => names.includes(k)),
    ),
    known,
  );
  const totals = grand
    ? Object.fromEntries(
        Object.entries(grand).map(([key, value]) => [
          labeled.columns[names.indexOf(key)]?.name ?? key,
          value,
        ]),
      )
    : undefined;
  const installments = included ?? (tables.length === 1 ? tables[0]?.installments : undefined);
  return {
    name: "calcular",
    coverage: covered,
    ...(installments ? { installments } : {}),
    ...labeled,
    ...(totals ? { totals } : {}),
    total: rows.length,
    cut: false,
    filters: {
      ...Object.fromEntries(tables.map((t) => [t.name, t.filters])),
      ...(descriptions.size ? { pivo: Object.fromEntries(descriptions) } : {}),
    },
  };
};

function intersect(raw: unknown, tables: Result[], groups: Parameters<Calculate>[3]) {
  let list;
  try {
    list = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return raw;
  }
  if (!Array.isArray(list)) return raw;
  return list.map((step) => {
    if (step?.op !== "filter" || typeof step.column !== "string") return step;
    const values: unknown[] = Array.isArray(step.value) ? step.value : [step.value];
    const group = (v: unknown): v is string => typeof v === "string" && /^GRUPO_\d+$/i.test(v);
    if (!values.some(group)) return step;
    if (!["eq", "contains", "in"].includes(step.test))
      throw Error("Para selecionar um grupo use eq ou in.");
    const [, id, field] = /^(r\d+)_(.+)$/.exec(step.column) ?? [];
    const name = field ?? step.column;
    const table = tables.find(
      (t) => (!id || id === t.name) && t.columns.some((c) => c.name === name),
    );
    if (!table) throw Error("Use uma coluna de pessoa da lista original para filtrar o grupo.");
    const present = new Set(table.rows.map((r) => r[name]));
    const selected = values.flatMap((v) => {
      if (!group(v)) return [v];
      const members = groups?.get(v.toUpperCase());
      if (!members) throw Error("Grupo desconhecido nesta conversa.");
      return [...members].filter((member) => present.has(member));
    });
    return { ...step, test: "in", value: [...new Set(selected)] };
  });
}
