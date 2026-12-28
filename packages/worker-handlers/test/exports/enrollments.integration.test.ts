import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import type { ExportTable } from "../../src/exports/workbook.js";
import { readExport } from "../../src/exports/listings.js";

const now = new Date("2026-03-17T15:00:00Z");
void after(() => db.$disconnect());

void test("the sheet has the enrollments without a contract and says what each one waits for", async () => {
  const sentinel = new Error("rollback");
  await assert.rejects(
    db.$transaction(async (tx) => {
      const { id: studentId } = await tx.student.create({
        data: { fullName: "Sintético Avulso", status: "ACTIVE" },
      });
      await tx.registration.create({
        data: { studentId, startsOn: new Date("2026-01-01"), endsOn: new Date("2027-01-01") },
      });
      const filters = { page: 1, query: "", studentId };
      const read = (missing?: "CONTRACT"): ReturnType<typeof readExport> =>
        readExport(tx, {
          source: { listing: "Contratos", filters: { ...filters, ...(missing && { missing }) } },
          actor: randomUUID(),
          now,
          finance: true,
        });
      const { headings, rows } = await read();
      const column = (name: string): ExportTable["rows"][number][number] | undefined =>
        rows[0]?.[headings.indexOf(name)];
      assert.equal(rows.length, 1);
      assert.deepEqual(
        ["Aluno", "Pagador", "Início", "Término", "Falta"].map((name) => column(name)),
        ["Sintético Avulso", "", "01/01/2026", "01/01/2027", "Sem turma, Sem contrato"],
      );
      const waiting = await read("CONTRACT");
      assert.deepEqual(waiting.rows, rows);
      throw sentinel;
    }),
    (error) => error === sentinel,
  );
});
