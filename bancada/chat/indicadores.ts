import { matriculados } from "./estados.js";
import { debtGroups } from "./grupo.js";
import { listar } from "./analises.js";
import { factIndex, runDataset, chatCatalog } from "../../packages/api/src/agent-data/index.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { now } from "./fixture.js";
import { Feedback, table, type Gate } from "./gate.js";
import type { Result, Row } from "./contract.js";
const catalog = (g: Gate) =>
  chatCatalog({ staffUser: g.staffUser, now }, (read) => withChatToolRead(g.db, read));
export function indicators(g: Gate) {
  const items = catalog(g).list("model").items;
  return (
    factIndex(g.staffUser) +
    "\nFixos por key: " +
    items.map((item) => "\n• " + item.key + " — " + item.description).join("")
  );
}
export async function indicadores(
  g: Gate,
  key: string,
  input: any = {},
  describe = false,
): Promise<Result> {
  const client = catalog(g);
  const item = client.list("model").items.find((i) => i.key === key);
  if (describe) {
    throw new Feedback(
      item ? JSON.stringify(item) : "Use fatos com measures, groupBy, period e filters.",
    );
  }
  if (item) {
    const unknown = Object.keys(input.filters ?? {}).filter(
      (k) => !item.filters.some((f) => f.name === k),
    );
    if (unknown.length)
      throw new Feedback(
        "Filtros indisponíveis em " + key + ": " + unknown.join(", ") + ". Use consultar.",
      );
  }
  if (Object.hasOwn(input, "dataset")) throw new Feedback("Informe medidas sem dataset.");
  await withChatToolRead(g.db, g.auth);
  if (
    key === "fatos" &&
    input.measures?.length === 1 &&
    input.measures[0] === "parcela.saldo" &&
    Array.isArray(input.groupBy) &&
    input.groupBy.includes("grupo")
  ) {
    const dimensions: string[] = input.groupBy;
    if (
      Object.keys(input).some((k) => !["measures", "groupBy", "period", "filters"].includes(k)) ||
      dimensions.some(
        (k) => !["grupo", "pagador", "tipo_cobranca", "mes", "situacao", "aluno"].includes(k),
      )
    )
      throw new Feedback("Eixo ou filtro não aplicado ao saldo por grupo.");
    const filters: Record<string, unknown> = {};
    for (const filter of input.filters ?? []) {
      const key = filter.column === "tipo_cobranca" ? "tipo" : filter.column;
      if (
        filter.operator !== "eq" ||
        !["grupo", "pagador", "tipo", "mes", "situacao", "aluno"].includes(key) ||
        Object.hasOwn(filters, key)
      )
        throw new Feedback("Filtro de saldo não aplicado.");
      filters[key] = filter.value;
    }
    if (input.period) {
      const { from, to } = input.period;
      if (
        !/^\d{4}-(0[1-9]|1[012])$/.test(from) ||
        !/^\d{4}-(0[1-9]|1[012])$/.test(to) ||
        Object.keys(input.period).some((k) => !["from", "to"].includes(k))
      )
        throw new Feedback("Use meses AAAA-MM em from e to.");
      filters.de = from + "-01";
      filters.ate = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5)), 0))
        .toISOString()
        .slice(0, 10);
    }
    const data = await listar(g, "lista_parcelas", filters);
    return {
      ...table(key, debtGroups(data.rows, dimensions), input),
      meaning: "Saldo por vencimento. Normal, acordo e outra são grupos exclusivos por parcela.",
    };
  }
  const dimensions: string[] = input.groupBy ?? [];
  const defaultTarget =
    key === "fatos" &&
    input.measures?.length === 1 &&
    input.measures[0] === "rematricula.alunos" &&
    !input.period &&
    !input.filters?.some((f: any) => f.column === "semestre_alvo");
  const target = defaultTarget ? g.periods.filter((p) => p.startDate > now).at(-1) : undefined;
  if (defaultTarget && !target) throw new Feedback("Sem semestre de destino cadastrado.");
  const request = target
    ? { ...input, groupBy: [...new Set([...dimensions, "aluno", "semestre_alvo"])] }
    : input;
  const r =
    key === "fatos"
      ? await runDataset(
          { db: g.db, client: "chat", staffUser: g.staffUser, now },
          { ...request, dataset: "recebiveis" },
        )
      : await client.run(key, input);
  if (r.status !== "ok")
    throw new Feedback(
      r.status === "denied"
        ? "Sem acesso."
        : "Combinação indisponível. Confira medida, eixos e período. Para retratos atuais omita period.",
    );
  const rows = r.rows.map((record) => {
    const row: Row = {};
    for (const c of r.columns) {
      const k = c.name;
      const value = record[k];
      if (k.endsWith("_id")) continue;
      if (c.identifiesPerson) {
        const id = record[k + "_id"];
        row[k] = typeof id === "string" && id ? g.token(id) : (g.safeCell(k, value) ?? null);
      } else if (typeof value === "number" || value === null) row[k] = value;
      else if (typeof value === "string" && /turma$/.test(k) && !k.endsWith("_turma"))
        row[k] = g.safeCell(k, value) ?? g.token("class:" + value, value, "TURMA");
      else if (c.controlled || c.type === "date") row[k] = g.safeCell(k, value) ?? value;
    }
    return row;
  });
  for (const { name, type } of r.columns)
    if (type === "money")
      for (const row of rows) {
        row[name + "_reais"] = row[name] ?? null;
        delete row[name];
      }
  const applied = {
    ...input,
    ...(item ? { groupBy: input.groupBy ?? item.groupBy.default } : {}),
    ...("period" in r ? { period: r.period } : {}),
  };
  if (target) {
    if (r.analysis?.truncated ?? r.model.truncated)
      throw new Feedback("Resultado incompleto para o semestre alvo.");
    const active = await matriculados(g);
    const grouped = new Map<string, { fields: Row; students: Set<string> }>();
    if (!dimensions.length) grouped.set("{}", { fields: {}, students: new Set() });
    for (const row of rows) {
      if (row.semestre_alvo !== g.token(target.id) && row.semestre_alvo !== target.name) continue;
      if (!active.has(String(row.aluno))) continue;
      const fields = Object.fromEntries(dimensions.map((d) => [d, row[d] ?? null]));
      const id = JSON.stringify(fields);
      const group = grouped.get(id) ?? { fields, students: new Set<string>() };
      group.students.add(String(row.aluno));
      grouped.set(id, group);
    }
    const totals = [...grouped.values()].map((group) => ({
      ...group.fields,
      "rematricula.alunos": group.students.size,
    }));
    return {
      ...table(key, totals, { ...applied, semestre_alvo: target.name, matriculado: true }),
      meaning: "Rematrícula de alunos com matrícula vigente, semestre alvo " + target.name,
    };
  }
  return {
    ...table(key, rows, applied, r.analysis?.truncated ?? r.model.truncated, r.model.rowCount),
    meaning: item?.description ?? "Medidas oficiais por combinação dos eixos solicitados",
  };
}
