import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { caller } from "../support/finance-test-support.js";
import { subject } from "./subject.js";

void it("matches home queues while restricting finance and teacher metrics", async (test) => {
  const student = await db.student.create({
    data: { fullName: "Pendência Sintética", status: "ACTIVE" },
  });
  test.after(async () => {
    await db.student.delete({ where: { id: student.id } });
  });
  const list = subject({
    hidden: "professor",
    nome: "lista_pendencias",
    paths: ["dashboard.pending", "classes.list"],
  });
  await list.check("detalhe", false);
  const page = await caller().dashboard.pending({ kind: "students" });
  const result = await list.read({ tipo: "students" });
  assert.equal(result.total, page.total);
  const filters = { aluno: list.token(student.id) };
  const selected = await list.read(filters);
  assert.ok(selected.rows.some((row) => row.area === "finance"));
  const restricted = await list.read(filters, "SECRETARY");
  assert.ok(restricted.rows.some((row) => row.tipo === "students"));
  assert.ok(restricted.rows.every((row) => row.area !== "finance" && !("professor" in row)));
});
