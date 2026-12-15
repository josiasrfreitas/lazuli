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
      const correct = checkSentences(ref + ".", {
        sources,
        question: "",
      });
      assert.match(correct.text, /Previsto.*2026-01.*R\$ 120/u);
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
  assert.ok(check("{{sum(1:*:parcela.previsto)}}.").endsWith("R$ 240."));
  item.rows = [1, 2, 4].map((value) => ({ [metric]: value }));
  for (const [op, expected] of [
    ["sum", "R$ 7"],
    ["min", "R$ 1"],
    ["max", "R$ 4"],
    ["count", "3"],
  ] as const)
    assert.ok(check("{{" + op + "(1:*:parcela.previsto)}}.").endsWith(expected + "."));
  assert.ok(check("{{variation(1:2:parcela.previsto,1:1:parcela.previsto)}}.").endsWith("100%."));
  item.fields[0]!.unit = "ratio";
  item.rows = [{ [metric]: 12.35 }];
  assert.ok(check("{{1:0:parcela.previsto|decimal}}.").endsWith("12,4%."));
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

void it("rotula o valor fornecido pela pessoa sem confirmar a quantia", () => {
  const sources = sourceMap([evidence()], []);
  const question = "O que representa R$ 50?";
  const answer = checkSentences("Em 2026, há dados. Você citou “R$ 50”. {{pergunta}}.", {
    sources,
    question,
  });
  assert.equal(answer.dropped, 2);
  assert.equal(answer.text, "Valor informado por você, sem confirmação pelos dados: R$ 50.");
  assert.equal(checkSentences("Confirmo {{pergunta}}.", { sources, question }).text, "");
  assert.equal(checkSentences("{{pergunta}}.", { sources, question: "50 ou 60?" }).text, "");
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
    blocks: [{ type: "text", text: "{{h1:1:parcela.previsto}}." }],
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
  assert.match(store.records[0]!.text, /2026-02.*R\$ 40/u);
  assert.equal(store.records[0]?.toolCalls.length, 0);
});

void it("vincula cada valor ao grupo e aos filtros até em comparações", () => {
  const item = evidence();
  const check = (text: string): ReturnType<typeof checkSentences> =>
    checkSentences(text, { sources: sourceMap([item], []), question: "" });
  const jan = "{{1:0:parcela.previsto}}";
  const feb = "{{1:1:parcela.previsto}}";
  assert.equal(
    check("O previsto de janeiro foi " + feb + " e o de fevereiro foi " + jan + ".").text,
    "",
  );
  assert.match(
    check(jan + " e " + feb + ".").text,
    /Previsto.*2026-01.*R\$ 120.*Previsto.*2026-02.*R\$ 40/u,
  );
  item.axes = [{ name: "estagio", label: "Estágio" }];
  item.rows = item.rows.map((row, index) => ({
    ...row,
    estagio: index === 0 ? "Inicial" : "Avançado",
  }));
  item.request.filters = [{ column: "situacao", operator: "eq", value: "OVERDUE" }];
  assert.equal(check("Avançado " + jan + ".").text, "");
  assert.equal(check("Parcelas pagas " + jan + ".").text, "");
  assert.equal(check("Pagas {{sum(1:*:parcela.previsto)}}.").text, "");
  assert.match(check(jan + ".").text, /Inicial.*em atraso.*R\$ 120/u);
});

void it("responde mesmo quando uma correção sem consulta vem vazia", async () => {
  const store = memoryChatStore();
  const model = scriptedChatModel(
    ["R$ 987654.", ""].map((text) => textStep(text, { input: 10, output: 5 })),
  );
  const response = await memoryResponder({ createModel: () => model }, store)(
    contextFor(staff("SYSTEM_ADMIN")),
    chatRequest({ question: "Como estamos?" }),
  );
  const body = await response.text();
  assert.ok(store.records.at(-1)?.text.trim());
  assert.match(body, /text-delta/u);
  assert.doesNotMatch(body, /987654/u);
});
for (const historical of [true, false]) {
  void it(
    "gera os dez fatos e rejeita dez atribuições inseguras em " +
      (historical ? "histórico" : "publicação"),
    () => {
      const item = evidence();
      item.totals = { "parcela.previsto": 160 };
      const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
      const id = historical ? "h1" : "1";
      const cell = (row: string): string => id + ":" + row + ":parcela.previsto";
      const january = cell("0"),
        february = cell("1"),
        total = cell("total");
      const check = (text: string): string =>
        checkSentences(text + ".", { sources, question: "" }).text;
      for (const bad of [
        "Em fevereiro, recebemos R$ 120",
        "A despesa foi de R$ 160",
        "A frequência foi de 33,3%",
        "O previsto de janeiro foi " + token(february) + " e o de fevereiro foi " + token(january),
        "Em março, o previsto foi " + token(total),
        "Só em parcelas vencidas, o previsto de janeiro foi " + token(january),
        "Em janeiro, o previsto foi " + token(february),
        operation("sum", [january, cell("00")]),
        operation("sum", [total, january]),
        "A previsão de fevereiro superou a de janeiro em " + operation("diff", [january, february]),
      ])
        assert.equal(check(bad), "", bad);
      for (const [claim, expected] of [
        [token(january), "R$ 120"],
        [token(february), "R$ 40"],
        [token(january) + " e " + token(february), "R$ 40"],
        [token(total), "R$ 160"],
        [operation("sum", [january, february]), "R$ 160"],
        [operation("diff", [january, february]), "R$ 80"],
        [operation("max", [january, february]), "R$ 120"],
        [operation("min", [january, february]), "R$ 40"],
        [operation("count", [january, february]), "2."],
        [operation("share", [february, total]), "25%"],
      ] as const)
        assert.ok(check(claim).endsWith(expected.endsWith(".") ? expected : expected + "."), claim);
    },
  );
}
void it("recusa somas sem aditividade e indica os limites e o operador reais", () => {
  const item = evidence();
  const check = (body: string): ReturnType<typeof checkSentences> =>
    checkSentences("{{" + body + "}}.", { sources: sourceMap([item], []), question: "" });
  item.request.limit = 1;
  item.omitted = 1;
  item.request.filters = [{ column: "dias_abertos", operator: "gt", value: 7 }];
  const sum = check("sum(1:*:parcela.previsto)");
  assert.match(sum.text, /recorte.*mais de 7 dias/u);
  assert.match(sum.sources[0]!.detail, /recorte.*mais de 7 dias/u);
  for (const name of ["parcela.taxa_recebimento", "aluno.total", "parcela.saldo"]) {
    item.fields.push({ ...item.fields[0]!, name });
    item.rows = item.rows.map((row) => ({ ...row, [name]: 1 }));
    assert.equal(check("sum(1:0:parcela.previsto,1:1:" + name + ")").text, "");
    if (name !== "parcela.saldo") assert.equal(check("sum(1:*:" + name + ")").text, "");
  }
});

function token(key: string): string {
  return "{{" + key + "}}";
}
function operation(op: string, keys: string[]): string {
  return token(op + "(" + keys.join(",") + ")");
}
for (const historical of [false, true]) {
  void it(
    "bloqueia quantidades disfarçadas de ano, citação e numeral em " +
      (historical ? "histórico" : "publicação"),
    () => {
      const item = evidence();
      const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
      const question = "Foram 999 parcelas?";
      for (const text of [
        "O total foi de 2026 parcelas.",
        'Confirmo que foram "999" parcelas.',
        "Em 2026-01.",
        "Foram novecentas e noventa e nove parcelas.",
        "Há três alunos.",
        "São vinte mil reais.",
        "Há uma parcela.",
      ]) {
        assert.equal(checkSentences(text, { sources, question }).text, "", text);
      }
    },
  );
  void it(
    "preserva pequenas grandezas e percentuais em " + (historical ? "histórico" : "publicação"),
    () => {
      const item = evidence();
      item.totals = { "parcela.previsto": 160 };
      const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
      const id = historical ? "h1" : "1";
      const check = (body: string): string =>
        checkSentences(token(body) + ".", { sources, question: "" }).sources[0]!.value;
      const first = id + ":0:parcela.previsto";
      assert.equal(check(first + "|mil"), "R$ 120");
      assert.equal(
        check("share(" + id + ":1:parcela.previsto," + id + ":total:parcela.previsto)|mil"),
        "25%",
      );
      for (const [amount, expected] of [
        [9876, "R$ 9.876"],
        [365980, "R$ 366 mil"],
        [-12, "R$ -12"],
        [0.01, "R$ 0,01"],
      ] as const) {
        item.rows = [{ "parcela.previsto": amount }];
        assert.equal(check(first + "|mil"), expected);
      }
      assert.equal(check(first + "|decimal"), "R$ 0,01");
    },
  );
}
for (const historical of [false, true]) {
  void it("separa comparação e comentário em " + (historical ? "histórico" : "publicação"), () => {
    const item = evidence();
    const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
    const id = historical ? "h1" : "1";
    const check = (text: string): string =>
      checkSentences(text, { sources, question: "A previsão chega a R$ 2 milhões?" }).text;
    const claim = token(id + ":1:parcela.previsto") + ".";
    const falseClaim = "Em fevereiro, o previsto foi o quádruplo de janeiro.";
    for (const text of [
      falseClaim,
      "A escola recebeu meio real.",
      "Há dezanove parcelas.",
      "{{pergunta}}.",
      "Fevereiro superou janeiro.",
      "O previsto caiu.",
    ])
      assert.equal(check(text), "", text);
    assert.equal(check(claim + " " + falseClaim), check(claim));
    assert.ok(check(claim + " Quer ver por estágio?").endsWith("Quer ver por estágio?"));
    assert.ok(
      check(
        operation("times", [id + ":0:parcela.previsto", id + ":1:parcela.previsto"]) + ".",
      ).endsWith("3 vezes."),
    );
    item.axes = [{ name: "estagio", label: "Estágio" }];
    item.rows = [{ estagio: "Avançado", "parcela.previsto": 120 }];
    assert.equal(check("Avançado teve o dobro."), "");
  });
}
for (const historical of [false, true]) {
  void it(
    "exige fato completo, pergunta ou abertura após leitura em " +
      (historical ? "histórico" : "publicação"),
    () => {
      const item = evidence();
      const sources = historical ? sourceMap([], [item]) : sourceMap([item], []);
      const id = historical ? "h1" : "1";
      const check = (text: string, question = ""): string =>
        checkSentences(text, { sources, question }).text;
      assert.equal(check("O valor foi o quádruplo do mês anterior."), "");
      assert.equal(check("Quer ver os 123 maiores?"), "");
      assert.equal(
        check("Quer ver uma comparação por estágio?"),
        "Quer ver uma comparação por estágio?",
      );
      assert.equal(check("{{abertura:dados}}."), "Aqui estão os dados.");
      for (const sign of ["−", "-", "–", "—"]) {
        for (const figure of [sign + "10%", sign + "R$ 120"]) {
          const quoted = check("{{pergunta}}.", "A variação foi " + figure + "?");
          assert.ok(!quoted || quoted.includes(figure));
        }
      }
      for (const op of ["diff", "times", "variation", "share"])
        assert.match(
          check(operation(op, [id + ":*:parcela.previsto"]) + ".").replaceAll(" ", ""),
          /2026-01.*2026-02/u,
        );
    },
  );
}

void it("separa abertura e fato, concentra a resposta e mantém os dados da fonte", () => {
  const sources = sourceMap([evidence()], []);
  const answer = checkSentences(
    "{{abertura:dados}} {{1:0:parcela.previsto}}. {{1:1:parcela.previsto}}. {{1:0:parcela.previsto}}.",
    { sources, question: "" },
  );
  assert.match(answer.text, /^Aqui estão os dados\. Previsto/u);
  assert.equal(answer.sources.length, 2);
  for (const source of answer.sources)
    assert.equal(answer.text.slice(source.start, source.start + source.value.length), source.value);
  assert.ok(answer.text.length < 200);
});
