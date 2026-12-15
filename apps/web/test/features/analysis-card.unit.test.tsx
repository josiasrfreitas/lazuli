import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatUIMessage } from "@lazuli/api";
import { AnswerCard } from "../../src/features/inicio/answer/answer-card.js";
import { LabMessage } from "../../src/features/chat-lab/chat-lab-page.js";

const item = "recebiveis";
const period = { kind: "none" } as const;
const result = {
  status: "ok" as const,
  item,
  period,
  columns: [],
  rows: [{ turma: "A", "parcela.previsto": 100 }],
  model: { item, period, columns: [], rowCount: 0, truncated: false },
  analysis: {
    dimensions: [{ name: "turma", label: "Turma", kind: "entity" as const }],
    measures: [
      {
        name: "parcela.previsto",
        label: "Previsto",
        unit: "money" as const,
        description: "Receita prevista",
      },
    ],
    formulas: [],
  },
};
function message(
  data: Partial<Extract<ChatUIMessage["parts"][number], { type: "data-catalog" }>["data"]>,
): ChatUIMessage {
  return {
    role: "assistant",
    id: "answer",
    parts: [{ id: "1", type: "data-catalog", data: { title: "Análise", ...data } }],
  };
}
for (const Card of [AnswerCard, LabMessage]) {
  void it(Card.name + " renders local analysis without model blocks", () => {
    const html = renderToStaticMarkup(<Card message={message({ result })} />);
    assert.match(html, /Receita prevista/u);
  });
}

for (const Card of [AnswerCard, LabMessage]) {
  void it(Card.name + " only loads an unfinished read while streaming", () => {
    const pending = message({});
    const html = renderToStaticMarkup(<Card message={pending} streaming />);
    assert.match(html, /Consultando Análise/u);
    assert.match(html, /shimmer/u);
    for (const state of [
      pending,
      message({ result: { status: "error" } }),
      message({ result: { status: "invalid", message: "Consulta indisponível." } }),
    ]) {
      const ended = renderToStaticMarkup(<Card message={state} onRetry={() => {}} />);
      assert.match(ended, /Tentar de novo/u);
      assert.doesNotMatch(ended, /shimmer/u);
    }
  });
  void it(Card.name + " distinguishes empty interface rows from withheld model rows", () => {
    const html = renderToStaticMarkup(
      <Card message={message({ result: { ...result, rows: [] } })} />,
    );
    assert.match(html, /Nenhum dado para esse recorte/u);
  });
}

for (const Card of [AnswerCard, LabMessage]) {
  void it(
    Card.name + " reports only active aggregation work and shows a weighted class table",
    () => {
      const aggregate = { axes: ["Turma", "Mês"], measures: ["Previsto", "Ticket médio"] };
      const active = renderToStaticMarkup(<Card message={message({ aggregate })} streaming />);
      assert.match(active, /Cruzando turma e mês…/u);
      assert.match(active, /Calculando previsto e ticket médio…/u);
      assert.doesNotMatch(active, /Montando/u);
      const ticket = {
        ...result,
        rows: [{ turma: "Sem turma", "parcela.previsto": 524616.01, "parcela.ticket": 361.55 }],
        analysis: {
          ...result.analysis,
          truncated: true,
          measures: [
            ...result.analysis.measures,
            {
              name: "parcela.ticket",
              unit: "money" as const,
              label: "Ticket médio",
              description: "Ticket ponderado",
            },
          ],
        },
      };
      const html = renderToStaticMarkup(<Card message={message({ result: ticket })} />);
      assert.match(html, /Todos os vencimentos, inclusive futuros/u);
      assert.match(html, /Resultado parcial/u);
      assert.match(html, /data-form="table"/u);
      assert.match(html, /361,55/u);
      assert.doesNotMatch(html, /Posição de hoje|Cruzando|Calculando/u);
    },
  );
}

for (const Card of [AnswerCard, LabMessage]) {
  void it(Card.name + " defines derived measures alongside facts", () => {
    const analysis = {
      ...result.analysis,
      formulas: [
        {
          name: "participacao",
          unit: "ratio" as const,
          formula: "participação do previsto",
          description: "É o percentual sobre o total.",
        },
      ],
    };
    const html = renderToStaticMarkup(
      <Card
        message={message({
          result: { ...result, analysis, rows: [{ ...result.rows[0], participacao: 1 }] },
        })}
      />,
    );
    assert.match(html, /Receita prevista.*É o percentual sobre o total\./u);
  });
  void it(Card.name + " defines only the catalog columns used in the answer", () => {
    const fixed = message({
      result: {
        status: "ok",
        item: "receita_mensal",
        period,
        model: result.model,
        rows: [{ recebido_pct: 80, previsto: 100 }],
        columns: [
          {
            name: "recebido_pct",
            label: "Recebido sobre previsto",
            type: "percent",
            identifiesPerson: false,
          },
        ],
        definitions: [
          {
            name: "recebido_pct",
            label: "Recebido sobre previsto",
            description: "É quanto entrou em relação ao previsto.",
          },
          { name: "previsto", label: "Previsto", description: "Vale o vencimento." },
        ],
      },
    });
    fixed.parts.push({
      type: "data-blocks",
      data: { blocks: [{ type: "table", result: "1", columns: ["recebido_pct"] }] },
    });
    const html = renderToStaticMarkup(<Card message={fixed} />);
    assert.match(html, /Definições das medidas.*É quanto entrou/u);
    assert.doesNotMatch(html, /Vale o vencimento/u);
  });
}
