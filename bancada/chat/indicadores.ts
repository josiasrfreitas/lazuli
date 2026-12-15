import { factIndex, runDataset, chatCatalog } from "../../packages/api/src/agent-data/index.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { now } from "./fixture.js";
import { Feedback, table, type Gate } from "./gate.js";
import type { Result, Row } from "./contract.js";
const catalog = (g: Gate) =>
  chatCatalog({ staffUser: g.staffUser, now }, (read) => withChatToolRead(g.db, read));
export function indicators(g: Gate) {
  const items = catalog(g).list("model").items;
  return factIndex(g.staffUser) + "\nFixos por key: " + items.map((item) => item.key).join(", ");
}
export async function indicadores(
  g: Gate,
  key: string,
  input: any = {},
  describe = false,
): Promise<Result> {
  const client = catalog(g);
  if (describe) {
    const item = client.list("model").items.find((i) => i.key === key);
    throw new Feedback(
      item ? JSON.stringify(item) : "Use fatos com measures, groupBy, period e filters.",
    );
  }
  await withChatToolRead(g.db, g.auth);
  const r =
    key === "fatos"
      ? await runDataset(
          { db: g.db, client: "chat", staffUser: g.staffUser, now },
          { ...input, dataset: "recebiveis" },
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
  return table(key, rows, input, r.analysis?.truncated ?? r.model.truncated, r.model.rowCount);
}
