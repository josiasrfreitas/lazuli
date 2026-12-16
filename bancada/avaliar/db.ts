import { db } from "../../packages/db/src/index.js";
import { verifyOrigin } from "../../packages/api/test/chat/eval/fixture.js";
import { readFileSync } from "node:fs";
import type { Dialog, Q } from "./light.js";
export { db };
export type Data = Record<string, string | number | null>[];
export type Truth = Q & { rows: Data; forbid: string[] };
export async function oracle(items: Dialog[]) {
  await verifyOrigin(db);
  return db.$transaction(
    async (tx) => {
      const files =
        process.env.EVAL_NAME === "chat_eval_completa365"
          ? ["views.sql", "amostra.sql"]
          : ["views.sql"];
      const statements = files
        .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
        .join("\n")
        .split(";")
        .filter((s) => s.trim());
      for (const s of statements)
        try {
          await tx.$executeRawUnsafe(s);
        } catch (e) {
          console.error(
            s.trim().slice(0, 35),
            e.meta?.driverAdapterError?.cause?.originalMessage?.slice(0, 105),
          );
          throw e;
        }
      async function rows(sql: string): Promise<Data> {
        const result = await tx.$queryRawUnsafe<{ data: Data[number] }[]>(
          "select row_to_json(r) data from (" + sql + ") r",
        );
        return result.map((r) => r.data);
      }
      const domains: Record<string, string[]> = {};
      for (const [key, sql] of Object.entries({
        turma: 'select portal_class_name from "Class" where deleted_at is null',
        aluno: 'select full_name from "Student" where deleted_at is null',
        docente: "select distinct docente from turmas",
        pagador: 'select name from "Payer" where deleted_at is null',
      }))
        domains[key] = (await rows(sql)).map((r) => String(Object.values(r)[0]));
      const answers = new Map<string, Truth[]>();
      for (const item of items) {
        const result: Truth[] = [];
        for (const t of item.turns) {
          const data = t.sql
            ? await rows(t.sql).catch((e) => {
                console.error(
                  item.id,
                  result.length + 1,
                  e.meta?.driverAdapterError?.cause?.originalMessage?.slice(0, 95),
                );
                throw e;
              })
            : [];
          const expected = data.flatMap((row) => Object.values(row));
          const forbid = t.domain
            ? domains[t.domain]!.filter((name) => !expected.includes(name))
            : [];
          result.push({ ...t, rows: data, forbid });
        }
        answers.set(item.id, result);
      }
      for (const s of statements.reverse())
        await tx.$executeRawUnsafe("drop view pg_temp." + /create temp view (\w+)/u.exec(s)![1]);
      return answers;
    },
    { timeout: 60000 },
  );
}
