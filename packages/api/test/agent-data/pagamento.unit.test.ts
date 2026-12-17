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

void it("exposes payments only to finance and rejects cash over billed by month and class", () => {
  assert.ok(validateFacts(identity, input));
  assert.ok(
    validateFacts(identity, {
      ...input,
      groupBy: ["dia", "contrato", "tipo_cobranca", "aluno", "pagador"],
    }),
  );
  assert.equal(
    validateFacts(identity, {
      ...input,
      groupBy: ["mes", "turma"],
      measures: ["pagamento.recebido", "parcela.previsto"],
      expressions: [
        { as: "taxa", expr: { fn: "div", args: ["pagamento.recebido", "parcela.previsto"] } },
      ],
    }),
    null,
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
              metodo: "Pix",
              aluno: name,
              aluno_id: name,
              pagador: name,
              pagador_id: name,
              "pagamento.recebido": 500,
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

void it("keeps two copies with different people and identical additive totals indistinguishable in model and audit", async () => {
  for (const groupBy of [["aluno", "pagador"], ["turma.professor"], ["mes", "metodo", "pagador"]]) {
    const query = { ...input, groupBy };
    const first = await copy(query, 1);
    const second = await copy(query, 2);
    assert.notDeepEqual(first.local, second.local);
    assert.deepEqual(first.remote, second.remote);
  }
});

void it("publishes configured methods only for authorized aggregate views", () => {
  const request = validateFacts(identity, input);
  assert.ok(request);
  const rows = [
    {
      mes: "2026-11",
      metodo: "Pix",
      "pagamento.recebido": 123,
      "pagamento.pagamentos": 1,
      "pagamento.pagadores_distintos": 1,
    },
  ];
  const result = projectFacts(request, rows);
  assert.equal(result.status, "ok");
  assert.equal(result.model.rows?.[0]?.metodo, "Pix");
  assert.equal(result.analysis?.measures[0]?.label, "Entradas no caixa");
  const scoped = projectFacts({ ...request, period: { from: "2026-11", to: "2026-11" } }, rows);
  assert.equal(scoped.status, "ok");
  assert.deepEqual(scoped.model.rows, result.model.rows);
});

void it("offers a dedicated due-date rate only to finance", () => {
  const rate = { ...input, measures: ["parcela.taxa_recebimento"], groupBy: ["mes", "turma"] };
  assert.ok(validateFacts(identity, rate));
  assert.match(factIndex(access), /parcela\.taxa_recebimento/u);
  assert.doesNotMatch(factIndex(access), /div\(pagamento/u);
  for (const role of ["TEACHER", "SECRETARY", "COORDINATOR"] as const)
    assert.equal(validateFacts({ ...identity, staffUser: staff(role) }, rate), null);
});

void it("allows a payment method cut only on cash movements", () => {
  const filters = [{ column: "metodo", operator: "eq", value: "Pix" }];
  const query = {
    ...input,
    groupBy: [],
    filters,
    period: { from: "2026-12-13", to: "2026-12-13" },
  };
  assert.ok(validateFacts(identity, query));
  for (const measures of [
    ["parcela.previsto"],
    ["pagamento.recebido", "parcela.previsto"],
    ["pendencia.total"],
  ])
    assert.equal(validateFacts(identity, { ...input, groupBy: [], filters, measures }), null);
});
