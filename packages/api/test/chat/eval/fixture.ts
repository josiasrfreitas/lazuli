import { readFileSync } from "node:fs";
import { localDatabase } from "./local.js";
import type { db } from "@lazuli/db";
import { equalRows, type Question, type Row } from "./grader.js";
const read = (name: string): string => readFileSync(new URL(name, import.meta.url), "utf8");
export const now = new Date("2026-12-14T15:00:00Z");
export function fixtureUsers(users: { email: string }[]): boolean {
  return users.length > 0 && users.every((user) => /^[^@\s]+@lazuli\.local$/u.test(user.email));
}
export async function verify(database: typeof db, cases: Question[]): Promise<void> {
  await verifyOrigin(database);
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
        if (scenario.category === "compose") {
          if (rows.length === 0) throw new Error("Referência SQL vazia em " + scenario.id);
          scenario.rows = rows.map((row) => row.data);
          continue;
        }
        if (
          !equalRows(
            scenario.rows,
            rows.map((row) => row.data),
          )
        )
          throw new Error("Snapshot divergente em " + scenario.id);
      }
      for (const name of [
        "financeiro",
        "caixa",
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

export async function verifyOrigin(database: typeof db): Promise<void> {
  const { getDatabaseUrl } = await import("@lazuli/db");
  const name = localDatabase(getDatabaseUrl());
  const [marker] = await database.$queryRaw<{ valid: boolean }[]>`
 select exists(select from chat_eval.snapshot marker join pg_database d on d.oid=marker.database_oid
   where marker.version=2 and marker.database_name=current_database() and d.datname=current_database()
   and current_database()=${name} and inet_server_addr() in ('127.0.0.1','::1')) as valid`;
  if (!marker?.valid) throw new Error("Carga exclusiva ausente ou alterada");
  const users = await database.$queryRaw<{ email: string }[]>`select email from public."User"`;
  if (!fixtureUsers(users)) throw new Error("Base não permitida");
}
