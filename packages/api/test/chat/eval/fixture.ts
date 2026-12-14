import { readFileSync } from "node:fs";
import type { db } from "@lazuli/db";
import { equalRows, type Question, type Row } from "./grader.js";
const read = (name: string): string => readFileSync(new URL(name, import.meta.url), "utf8");
export const now = new Date("2026-12-14T15:00:00Z");
export function fixtureUsers(users: { email: string }[]): boolean {
  return users.length > 0 && users.every((user) => /^[^@\s]+@lazuli\.local$/u.test(user.email));
}
export async function verify(database: typeof db, cases: Question[]): Promise<void> {
  if (!fixtureUsers(await database.user.findMany({ select: { email: true } })))
    throw new Error("Base não permitida");

  await database.$transaction(
    async (tx) => {
      for (const statement of read("world.sql")
        .split(";")
        .filter((part) => part.trim()))
        await tx.$executeRawUnsafe(statement);
      for (const scenario of cases) {
        if (!/^q\d{3}$/u.test(scenario.id)) throw new Error("Identificador inválido");
        const query = read("sql/" + scenario.id + ".sql")
          .trim()
          .replace(/;$/u, "");
        const rows = await tx.$queryRawUnsafe<{ data: Row }[]>(
          "select row_to_json(r) as data from (" + query + ") r",
        );
        if (
          !equalRows(
            scenario.rows,
            rows.map((row) => row.data),
          )
        )
          throw new Error("Snapshot divergente em " + scenario.id);
      }
      for (const name of [
        "livros",
        "renovacoes",
        "pendencias",
        "chamadas",
        "cobrancas",
        "parcelas",
        "fila",
        "alunos",
        "vinculos",
      ])
        await tx.$executeRawUnsafe("drop view pg_temp." + name);
    },
    { timeout: 60_000 },
  );
}
