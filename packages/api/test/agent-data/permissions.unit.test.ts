import assert from "node:assert/strict";
import { it } from "node:test";
import type { JsonValue } from "@lazuli/api";
import { executeChatDataset, facts } from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";

const roles = ["ADMIN", "SYSTEM_ADMIN", "SECRETARY", "COORDINATOR", "TEACHER"] as const;

async function check(
  { role, allowed }: { role: (typeof roles)[number]; allowed: boolean },
  input: Record<string, JsonValue>,
): Promise<void> {
  let reads = 0;
  const result = await executeChatDataset(
    {
      access: staff(role),
      read: () => {
        reads++;
        return Promise.resolve({ status: "error" });
      },
    },
    { input: { dataset: "recebiveis", ...input }, calls: [], simulate: false },
  );
  assert.equal(reads, Number(allowed), JSON.stringify(input));
  if (!allowed)
    assert.deepEqual(result.forModel, {
      code: "not_permitted",
      message: "Você não tem permissão para consultar esses dados.",
    });
}

for (const role of roles) {
  const privileged = role === "ADMIN" || role === "SYSTEM_ADMIN";
  void it(`checks each fact grouping at the chat tool for ${role}`, async () => {
    for (const fact of facts) {
      const metric = fact.measures[0];
      for (const { name } of fact.dimensions) {
        const teacher = ["professor", "docente_responsavel"].includes(name);
        const financial = ["parcela", "pagamento"].includes(fact.name);
        const contracts = name === "pagador_contrato" || fact.name === "material";
        const allowed =
          privileged ||
          (!teacher &&
            !financial &&
            (role === "COORDINATOR" || (role === "SECRETARY" && !contracts)));
        await check({ role, allowed }, { measures: [metric.name], groupBy: [name] });
      }
    }
  });
  void it(`checks teacher paths, sorting, filters and calculations for ${role}`, async () => {
    const measures = ["chamada.presencas"];
    for (const column of ["professor", "turma.professor", "aluno.turma.professor"]) {
      const groupBy = ["mes", column];
      await check(
        { role, allowed: privileged },
        { measures, groupBy, sort: { column, direction: "desc" } },
      );
      await check(
        { role, allowed: privileged },
        {
          measures,
          groupBy,
          expressions: [{ as: "parte", expr: { fn: "share", args: measures } }],
        },
      );
      await check(
        { role, allowed: false },
        { measures, groupBy: [], filters: [{ column, operator: "eq", value: "Docente" }] },
      );
      await check(
        { role, allowed: false },
        { measures, groupBy: [], sort: { column, direction: "asc" } },
      );
    }
  });
}
