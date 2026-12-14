import {
  createAnswer,
  createCatalogClientForRequest,
  createTRPCContext,
  validateAnswer,
  type ChatUIMessage,
} from "@lazuli/api";
import { headers } from "next/headers";

/*
 * Real answers for the laboratory, built on the server through the chat's own path without a
 * model (this checkout has no provider key, and the laboratory makes no provider call): each
 * question's reads run through the chat's catalog client for the signed-in person
 * (`createCatalogClientForRequest`, the same `consultar` envelope) and the hand-written block
 * specification is checked by the server's validator (`validateAnswer`), exactly as a model's
 * answer would be. A specification the validator refuses becomes the `data-invalid` part the
 * chat would send. The messages carry the same parts the chat streams.
 */

type Question = {
  id: string;
  question: string;
  text: string;
  reads: { id: string; title: string; key: string; input: Record<string, string | string[]> }[];
  blocks: unknown[];
};

const QUESTIONS: readonly Question[] = [
  {
    id: "real-1",
    question: "Como estão frequência e notas por faixa etária neste semestre?",
    text: "Resposta montada pelo laboratório sobre dados reais do catálogo (nenhum modelo respondeu).",
    reads: [
      {
        id: "1",
        title: "Indicadores pedagógicos",
        key: "indicadores_pedagogicos",
        input: { groupBy: ["faixa_etaria"] },
      },
    ],
    blocks: [
      {
        type: "stat",
        result: "1",
        label: "Alunos no semestre",
        column: "alunos",
        aggregate: "sum",
      },
      { type: "stat", result: "1", label: "Ocorrências", column: "ocorrencias", aggregate: "sum" },
      {
        type: "chart",
        result: "1",
        title: "Frequência por faixa etária",
        x: "faixa_etaria",
        series: [{ column: "frequencia_pct", mark: "bar" }],
      },
      {
        type: "table",
        result: "1",
        columns: ["faixa_etaria", "alunos", "frequencia_pct", "nota_media", "ocorrencias"],
      },
    ],
  },
  {
    id: "real-2",
    question: "Quantos alunos aguardam turma em cada estágio?",
    text: "Resposta montada pelo laboratório sobre dados reais do catálogo (nenhum modelo respondeu).",
    reads: [{ id: "1", title: "Demanda por estágio", key: "demanda_por_estagio", input: {} }],
    blocks: [
      {
        type: "stat",
        result: "1",
        label: "Na fila regular",
        column: "fila_regular",
        aggregate: "sum",
      },
      {
        type: "chart",
        result: "1",
        title: "Fila regular por estágio",
        x: "estagio",
        series: [
          { column: "fila_regular", mark: "bar" },
          { column: "entradas_ppt", mark: "bar" },
        ],
      },
    ],
  },
];

async function answerFor(
  client: ReturnType<typeof createCatalogClientForRequest>,
  question: Question,
): Promise<ChatUIMessage[]> {
  const answer = createAnswer(client);
  const parts: ChatUIMessage["parts"] = [{ type: "text", text: question.text, state: "done" }];
  for (const read of question.reads) {
    const output = await answer.run(read.id, { key: read.key, input: read.input });
    const result = output.forInterface;
    parts.push({
      type: "data-catalog",
      id: read.id,
      data: {
        title: read.title,
        result,
        ...(result.status === "ok" ? { input: read.input } : {}),
      },
    });
  }
  const valid = validateAnswer({ blocks: question.blocks } as never, answer);
  parts.push(
    valid.ok ? { type: "data-blocks", data: valid.spec } : { type: "data-invalid", data: true },
  );
  return [
    { id: `${question.id}-q`, role: "user", parts: [{ type: "text", text: question.question }] },
    { id: `${question.id}-a`, role: "assistant", parts },
  ];
}

/** The laboratory's real conversation for the signed-in person (only reads they may run). */
export async function realConversation(email: string): Promise<ChatUIMessage[]> {
  const context = await createTRPCContext({
    session: { user: { email } },
    headers: await headers(),
  });
  const client = createCatalogClientForRequest(context);
  const messages: ChatUIMessage[] = [];
  for (const question of QUESTIONS) messages.push(...(await answerFor(client, question)));
  return messages;
}
