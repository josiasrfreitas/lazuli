import assert from "node:assert/strict";
import { it } from "node:test";
import {
  executeChatDataset,
  factIndex,
  projectFacts,
  validateFacts,
} from "../../src/agent-data/index.js";
import { staff } from "../support/catalog-probes.js";

const access = staff("ADMIN");
const identity = { client: "chat", staffUser: access } as const;
const input = {
  dataset: "recebiveis",
  measures: ["pagamento.recebido", "pagamento.pagamentos", "pagamento.pagadores_distintos"],
  groupBy: ["mes", "metodo"],
};

void it("exposes payments only to finance and supports receipts over billed by month and class", () => {
  assert.ok(validateFacts(identity, input));
  assert.ok(
    validateFacts(identity, {
      ...input,
      groupBy: ["dia", "contrato", "tipo_cobranca", "aluno", "pagador"],
    }),
  );
  assert.ok(
    validateFacts(identity, {
      ...input,
      groupBy: ["mes", "turma"],
      measures: ["pagamento.recebido", "parcela.previsto"],
      expressions: [
        { as: "taxa", expr: { fn: "div", args: ["pagamento.recebido", "parcela.previsto"] } },
      ],
    }),
  );
  for (const role of ["TEACHER", "COORDINATOR", "SECRETARY"] as const) {
    assert.equal(validateFacts({ ...identity, staffUser: staff(role) }, input), null);
    assert.doesNotMatch(factIndex(staff(role)), /pagamento\.recebido/u);
  }
});

async function copy(
  query: typeof input,
  value: number,
): Promise<{ local: string; remote: string }> {
  const request = validateFacts(identity, query);
  assert.ok(request);

  const calls: Parameters<typeof executeChatDataset>[1]["calls"] = [];
  const name = "Fixture " + String(value);
  const result = await executeChatDataset(
    {
      access,
      read: () =>
        Promise.resolve(
          projectFacts(request, [
            {
              mes: "2026-11",
              "turma.professor": name,
              "turma.professor_id": name,
              metodo: name,
              aluno: name,
              aluno_id: name,
              pagador: name,
              pagador_id: name,
              "pagamento.recebido": value,
              "pagamento.pagamentos": value,
              "pagamento.pagadores_distintos": value,
            },
          ]),
        ),
    },
    { input: query, calls, simulate: false },
  );
  assert.equal(result.forInterface.status, "ok");
  return {
    local: JSON.stringify(result.forInterface),
    remote: JSON.stringify([result.forModel, calls]),
  };
}

void it("keeps two copies with different people, amounts and free-text methods indistinguishable in model and audit", async () => {
  for (const groupBy of [["aluno", "pagador"], ["turma.professor"], ["mes", "metodo"]]) {
    const query = { ...input, groupBy };
    const first = await copy(query, 1);
    const second = await copy(query, 2);
    assert.notDeepEqual(first.local, second.local);
    assert.deepEqual(first.remote, second.remote);
  }
});
