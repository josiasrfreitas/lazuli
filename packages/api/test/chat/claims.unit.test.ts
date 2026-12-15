import assert from "node:assert/strict";
import { it } from "node:test";
import { checkSentences, sourceMap } from "../../src/chat/claims.js";
import type { Evidence } from "../../src/chat/evidence.js";
import { staff } from "../support/catalog-probes.js";
import { validateFacts, projectFacts } from "../../src/agent-data/index.js";
import { evidenceFor, alreadyShown } from "../../src/chat/evidence.js";
import {
  chatRequest,
  memoryResponder,
  scriptedChatModel,
  textStep,
  memoryChatStore,
} from "../support/chat-test-support.js";
import { contextFor } from "../support/support.js";
function evidence(): Evidence {
  const request = validateFacts(
    { staffUser: staff("SYSTEM_ADMIN"), client: "chat" },
    { dataset: "recebiveis", groupBy: ["mes"], measures: ["parcela.previsto"] },
  )!;
  const result = projectFacts(request, [
    { mes: "2026-01", "parcela.previsto": 120 },
    { mes: "2026-02", "parcela.previsto": 40 },
  ]);
  if (result.status !== "ok") throw new Error("Resultado ausente");
  return evidenceFor(request, { result, today: "2026-12-15" });
}
for (const historical of [true, false]) {
  void it(
    "recusa quantidades sem fonte e trocas de medida ou mês em " +
      (historical ? "histórico" : "publicação"),
    () => {
      const item = evidence();
      const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
      const id = historical ? "h1" : "1";
      const ref = "{{" + id + ":0:parcela.previsto}}";
      const bad = [
        "Em fevereiro, recebemos R$ 120.",
        "A despesa foi de R$ 160.",
        "A frequência foi de 33,3%.",
        "Recebemos R$ 987654.",
        "O previsto foi R$ 120.",
        "O caixa é de " + ref + ".",
        "A despesa foi de " + ref + ".",
        "A frequência foi de " + ref + ".",
        "O saldo é " + ref + ".",
        "Em fevereiro, o previsto foi " + ref + ".",
        "O previsto foi {{" + id + ":5:parcela.previsto}}.",
        "A previsão foi de {{" + id + ":0:parcela.saldo}}.",
        "A receita foi de R$ 2026.",
        "A taxa de recebimento foi " + ref + ".",
        "O previsto é {{sum(" + id + ":0:parcela.previsto," + id + ":0:parcela.previsto)}}.",
      ];
      for (const text of bad)
        assert.equal(checkSentences(text, { sources, question: "" }).text, "", text);
      const correct = checkSentences("Em janeiro, o previsto foi " + ref + ".", {
        sources,
        question: "",
      });
      assert.equal(correct.text, "Em janeiro, o previsto foi R$ 120.");
      assert.match(correct.sources[0]!.detail, /Previsto.*2026-01/u);
    },
  );
}
void it("soma células iguais e séries, arredonda decimal e calcula operações fechadas", () => {
  const item = evidence();
  const sources = sourceMap([item], []);
  const check = (text: string): string => checkSentences(text, { sources, question: "" }).text;
  const metric = "parcela.previsto";
  item.rows = [120, 120].map((value) => ({ [metric]: value }));
  assert.equal(check("Total {{sum(1:*:parcela.previsto)}}."), "Total R$ 240.");
  item.rows = [1, 2, 4].map((value) => ({ [metric]: value }));
  for (const [op, expected] of [
    ["sum", "R$ 7"],
    ["min", "R$ 1"],
    ["max", "R$ 4"],
    ["count", "3"],
  ] as const)
    assert.equal(check("Valor {{" + op + "(1:*:parcela.previsto)}}."), "Valor " + expected + ".");
  assert.equal(
    check("Variação {{variation(1:2:parcela.previsto,1:1:parcela.previsto)}}."),
    "Variação 100%.",
  );
  item.fields[0]!.unit = "ratio";
  item.rows = [{ [metric]: 12.35 }];
  assert.equal(check("Valor {{1:0:parcela.previsto|decimal}}."), "Valor 12,4%.");
});
void it("distingue ordem e limite na decisão de repetir", () => {
  const item = evidence();
  item.displayed = true;
  assert.equal(alreadyShown(item, [item]), true);
  const limited = structuredClone(item);
  limited.request.limit = 1;
  assert.equal(alreadyShown(limited, [item]), false);
  if (limited.request.dataset === "fixed") throw new Error("esperava fatos");
  limited.request.sort = { column: "parcela.previsto", direction: "asc" };
  const reversed = structuredClone(limited);
  reversed.request.sort = { column: "parcela.previsto", direction: "desc" };
  assert.equal(alreadyShown(reversed, [limited]), false);
});
void it("corrige uma vez mesmo sem histórico e exclui a frase inventada do registro", async () => {
  const store = memoryChatStore();
  const draft = "Recebemos R$ 987654. Não há base para concluir.";
  const model = scriptedChatModel([1, 2].map(() => textStep(draft, { input: 10, output: 5 })));
  const response = await memoryResponder({ createModel: () => model }, store)(
    contextFor(staff("SYSTEM_ADMIN")),
    chatRequest({ question: "Como estamos?" }),
  );
  const body = await response.text();
  assert.equal(model.doStreamCalls.length, 2);
  assert.doesNotMatch(body, /987654/u);
  assert.equal(store.records[0]?.text, "Não há base para concluir.");
  assert.equal(store.records[0]?.droppedSentences, 1);
});

void it("aceita só datas verificadas e números citados literalmente pela pessoa", () => {
  const sources = sourceMap([evidence()], []);
  const question = "O que representa R$ 50?";
  const answer = checkSentences(
    "Em 2026, a previsão era {{1:0:parcela.previsto}}. Em 2025 não houve entrada. Você citou “R$ 50”. Você citou “R$ 500”.",
    { sources, question },
  );
  assert.equal(answer.dropped, 2);
  assert.equal(answer.text, "Em 2026, a previsão era R$ 120. Você citou “R$ 50”.");
});

void it("exibe a fonte de uma resposta derivada sem repetir a leitura nem a tabela", async () => {
  const store = memoryChatStore();
  const start = store.startTurn;
  store.startTurn = async (turn) => {
    const state = await start(turn);
    const content = JSON.stringify({
      evidence: [{ ...evidence(), id: "h1" }],
      text: "Confira a tabela.",
    });
    return state && { ...state, history: [{ role: "assistant", content }] };
  };
  const draft = JSON.stringify({
    blocks: [{ type: "text", text: "Em fevereiro, a previsão foi {{h1:1:parcela.previsto}}." }],
  });
  const model = scriptedChatModel([textStep(draft, { input: 10, output: 5 })]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    contextFor(staff("SYSTEM_ADMIN")),
    chatRequest({ question: "E fevereiro?" }),
  );
  const body = await response.text();
  assert.match(body, /data-sources/u);
  assert.match(body, /text-delta/u);
  assert.doesNotMatch(body, /data-catalog|data-blocks/u);
  assert.equal(store.records[0]?.text, "Em fevereiro, a previsão foi R$ 40.");
  assert.equal(store.records[0]?.toolCalls.length, 0);
});
