import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "@lazuli/db";
import { verifyOrigin } from "../fixture.js";

export type Scenario = {
  id: string;
  role: "ADMIN" | "SECRETARY" | "COORDINATOR";
  goal: string;
  essential: boolean;
  turns: { truth: string; question: string }[];
};
export type Row = Record<string, string | number | null>;
export type Truth = { subject: string; shape: string; rows: Row[] };
export const basic = new Set([
  "turmas",
  "docentes",
  "aulas",
  "vagas",
  "alocacao",
  "contratos",
  "calendario",
]);
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
export function scenarios(tier: string, path?: string): Scenario[] {
  const dev = JSON.parse(read("dev.json")) as Scenario[];
  if (tier === "essencial") return dev.filter((item) => item.essential);
  if (tier === "dev") return dev;
  if (tier !== "completo" || !path) throw new Error("Informe a amostra lacrada");
  const raw = readFileSync(path);
  if (createHash("sha256").update(raw).digest("hex") !== read("sealed.sha256").trim())
    throw new Error("Amostra alterada");
  return [...dev, ...(JSON.parse(raw.toString()) as Scenario[])];
}
export async function truths(items: Scenario[]): Promise<Map<string, Truth>> {
  await verifyOrigin(db);
  const needed = new Set(items.flatMap((item) => item.turns.map((turn) => turn.truth)));
  return db.$transaction(
    async (tx) => {
      const result = new Map<string, Truth>();
      const views = read("views.sql")
        .split(";")
        .filter((sql) => sql.trim());
      for (const view of views) await tx.$executeRawUnsafe(view);
      for (const statement of read("answers.sql")
        .split(";")
        .filter((sql) => sql.trim())) {
        const [header, ...lines] = statement.trim().split("\n");
        const [, key, subject, shape] = header!.split(" ");
        if (!key || !subject || !shape || result.has(key))
          throw new Error("Cabeçalho SQL inválido");
        if (!needed.has(key)) continue;
        const data = await tx.$queryRawUnsafe<{ data: Row }[]>(
          "select row_to_json(r) data from (" + lines.join("\n") + ") r",
        );
        result.set(key, { subject, shape, rows: data.map((row) => row.data) });
      }
      for (const view of views.reverse()) {
        const name = /create temp view (\w+)/u.exec(view)?.[1];
        if (!name) throw new Error("Visão inválida");
        await tx.$executeRawUnsafe("drop view pg_temp." + name);
      }
      if (result.size !== needed.size) throw new Error("Falta referência SQL");
      return result;
    },
    { timeout: 60000 },
  );
}
