import { columns } from "../chat/columns.js";
import { operacao } from "./operacao.js";
import { escola } from "./escola.js";
import { financeiro } from "./financeiro.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { reachesAll } from "../../packages/api/src/trpc/rbac.js";
import { Feedback, table, norm, type Gate } from "../chat/gate.js";
import type { Result } from "../chat/contract.js";
import type { lista } from "./base.js";
import { academico } from "./academico.js";
const listas: Record<string, ReturnType<typeof lista>> = {
  ...academico,
  ...financeiro,
  ...escola,
  ...operacao,
};
export function descricoes(g: Gate): Record<string, string> {
  return Object.fromEntries(
    Object.entries(listas)
      .filter(([, s]) => reachesAll(g.staffUser) && s.paths.every((p) => g.access.has(p)))
      .map(([n, s]) => [n, s.meaning]),
  );
}
export async function listar(
  g: Gate,
  nome: string,
  filtros: Record<string, any> = {},
): Promise<Result> {
  if (!Object.hasOwn(descricoes(g), nome))
    throw new Feedback("Lista indisponível para este perfil.");
  const { de, ate, ...eq } = filtros;
  for (const v of [de, ate])
    if (
      v !== undefined &&
      (typeof v !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(v) ||
        isNaN(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v)
    )
      throw new Feedback("Use de e ate em AAAA-MM-DD.");
  if (de > ate) throw new Feedback("Intervalo invertido.");
  const range = { ...(de && { gte: new Date(de) }), ...(ate && { lte: new Date(ate) }) };
  const spec = listas[nome];
  let rows = await withChatToolRead(g.db, async (tx) => {
    await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    await g.auth(tx);
    return spec.read({ g, tx, de, ate, range, id: (key) => (key ? g.token(key) : null) });
  });
  for (const [k, v] of Object.entries(eq)) {
    if (
      !Object.hasOwn(rows[0] ?? columns[nome] ?? {}, k) ||
      (!["string", "number", "boolean"].includes(typeof v) && v !== null)
    )
      throw new Feedback(
        "Use de, ate ou igualdade simples nas colunas retornadas. Filtro não aplicado: " + k,
      );
  }
  if (de || ate)
    rows = rows.filter(
      (r) => typeof r.data === "string" && (!de || r.data >= de) && (!ate || r.data <= ate),
    );
  rows = rows.filter((r) =>
    Object.entries(eq).every(
      ([k, v]) =>
        r[k] === v || (typeof v === "string" && typeof r[k] === "string" && norm(r[k]) === norm(v)),
    ),
  );
  if (rows.length > 5000)
    throw new Feedback("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
  const result = table(nome, rows, filtros);
  if (!rows.length) {
    const types = { d: "date", n: "number", b: "boolean", t: "text" } as const;
    result.columns = Object.entries(columns[nome]).map(([name, code]) => ({
      name,
      type: types[code as keyof typeof types],
      ...(/_reais$/.test(name) ? { unit: "reais" } : {}),
    }));
  }
  return { ...result, meaning: spec.meaning };
}
