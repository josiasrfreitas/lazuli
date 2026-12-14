import type { ChatToolRead } from "./tool-read.js";
import { z } from "@lazuli/validators";
import { tool, type InferUITools, type Tool, type UIDataTypes, type UIMessage } from "ai";

import type { ChatAccess, ChatDataClass } from "./access.js";
import {
  enrollmentAggregate,
  fictitiousEnrollments,
  type FictitiousEnrollments,
} from "./fictitious-enrollments.js";
import { fictitiousRevenue, type FictitiousRevenue } from "./fictitious-revenue.js";

const monthSchema = z
  .string()
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u)
  .describe("Calendar month as YYYY-MM");
const periodSchema = z.object({ startMonth: monthSchema, endMonth: monthSchema });

const MONTH_KEY_LENGTH = 7;

type Period = { startMonth: string; endMonth: string };

/**
 * What a tool that reads a restricted data class returns. A refusal is a result, not an error: the
 * interface draws a fixed card from it and the model is told only that the read was refused.
 */
export type ChatRestrictedResult<Data> =
  | ({ status: "ok" } & Data)
  | { status: "denied"; dataClass: ChatDataClass };

export type ChatTools = {
  enrollmentsByMonth: Tool<Period, FictitiousEnrollments>;
  revenueByMonth: Tool<Period, ChatRestrictedResult<FictitiousRevenue>>;
};

export type ChatToolName = keyof ChatTools;

/** What any of the chat's tools may return to the interface. */
export type ChatToolOutput = FictitiousEnrollments | ChatRestrictedResult<FictitiousRevenue>;

/**
 * The restricted data class each tool exposes, or null for none. This is the declaration the read
 * catalog reuses: `restrictedRead` refuses from it, and the ledger records it with a refusal.
 */
export const CHAT_TOOL_DATA_CLASS = {
  enrollmentsByMonth: null,
  revenueByMonth: "revenue-totals",
} as const satisfies Record<ChatToolName, ChatDataClass | null>;

export type ChatToolOptions = {
  readTool: ChatToolRead;
  /** Today in `America/Sao_Paulo`, as `YYYY-MM-DD`. */
  today: string;
  /** What the acting profile may read; asked when a tool is called, never when tools are listed. */
  access: ChatAccess;
  /** Lab switch: makes the tool throw so the interface's error state can be exercised. */
  simulateToolFailure?: boolean;
};

/**
 * Runs `read` only when the acting profile has the tool's data class. A refused call computes
 * nothing and returns the typed refusal.
 */
export function restrictedRead<Input, Data>(guard: {
  dataClass: ChatDataClass;
  access: ChatAccess;
  read: (input: Input) => Data;
}): (input: Input) => ChatRestrictedResult<Data> {
  return (input) =>
    guard.access.allows(guard.dataClass)
      ? { status: "ok", ...guard.read(input) }
      : { status: "denied", dataClass: guard.dataClass };
}

/**
 * The chat's tools. Each tool returns the full result to the interface and declares, in
 * `toModelOutput`, the reduced aggregate that is the only thing sent back to the model.
 *
 * Every profile is offered the same tools: a profile without the data class is refused when it
 * calls, so the list never reveals what a person may see.
 */
export function createChatTools(options: ChatToolOptions): ChatTools {
  const currentMonth = options.today.slice(0, MONTH_KEY_LENGTH);
  return {
    enrollmentsByMonth: tool({
      description:
        "New enrollments per month for an inclusive period (fictitious demonstration data). " +
        "The interface renders the chart and the list of enrollments from this call.",
      inputSchema: periodSchema,
      execute: ({ startMonth, endMonth }) =>
        options.readTool(() => {
          if (options.simulateToolFailure === true)
            throw new Error("Falha simulada pelo laboratório.");
          return fictitiousEnrollments({ startMonth, endMonth, currentMonth });
        }),
      toModelOutput: ({ output }) => ({ type: "json", value: enrollmentAggregate(output) }),
    }),
    revenueByMonth: tool({
      description:
        "Expected and received revenue per month, in cents of BRL, for an inclusive period " +
        "(fictitious demonstration data). The interface renders the chart from this call.",
      inputSchema: periodSchema,
      execute: (input) =>
        options.readTool(() =>
          restrictedRead({
            dataClass: CHAT_TOOL_DATA_CLASS.revenueByMonth,
            access: options.access,
            read: ({ startMonth, endMonth }: Period) =>
              fictitiousRevenue({ startMonth, endMonth, currentMonth }),
          })(input),
        ),
      toModelOutput: ({ output }) => ({
        type: "json",
        value: revenueModelOutput(
          options.access.allows(CHAT_TOOL_DATA_CLASS.revenueByMonth)
            ? output
            : { status: "denied", dataClass: CHAT_TOOL_DATA_CLASS.revenueByMonth },
        ),
      }),
    }),
  };
}

/**
 * What the model sees of a revenue call. A refusal is a bare fact, without amounts and without an
 * instruction: what to say about it is in the system instructions.
 */
export function revenueModelOutput(
  output: ChatRestrictedResult<FictitiousRevenue>,
):
  | ({ status: "ok"; fictitious: true } & Period)
  | { status: "denied"; reason: "missing-permission" } {
  return output.status === "denied"
    ? { status: "denied", reason: "missing-permission" }
    : { status: "ok", fictitious: true, startMonth: output.startMonth, endMonth: output.endMonth };
}

/** Message shape shared by the route and the interface; tool parts are `tool-<toolName>`. */
/** Sent with each answer: the session the server recorded it in, which the browser sends back. */
export type ChatMessageMetadata = { sessionId?: string; modelId?: string; modelFallback?: boolean };

export type ChatUIMessage = UIMessage<ChatMessageMetadata, UIDataTypes, InferUITools<ChatTools>>;

export function chatInstructions(today: string): string {
  return [
    "Quando receber apenas o período, indique o gráfico sem inventar números.",
    "Você é o assistente do Lazuli, o sistema de gestão de uma escola de inglês no Brasil.",
    `Hoje é ${today} (fuso de São Paulo).`,
    "Responda em português do Brasil, em no máximo três frases.",
    "Para qualquer pergunta sobre matrículas, chame a ferramenta enrollmentsByMonth com o período " +
      "pedido; um semestre são seis meses e o período termina no mês atual quando não for dito.",
    "Para qualquer pergunta sobre faturamento ou receita, chame a ferramenta revenueByMonth com o " +
      "período pedido; os valores vêm em centavos de real.",
    "A interface já mostra o gráfico e a lista: responda em uma ou duas frases, com o total e um " +
      "destaque, e não liste os valores mês a mês.",
    "A conversa continua: numa pergunta de continuação, como 'e no semestre anterior?' ou 'mostre " +
      "só agosto', use o assunto e o período das perguntas anteriores e chame a ferramenta de novo.",
    'Quando uma ferramenta devolver status "denied", a pessoa não tem permissão para ver esse ' +
      "dado: diga isso em uma frase, não chame a ferramenta de novo e não estime, deduza nem " +
      "invente valores. A interface já mostra o aviso de permissão.",
    "Os dados são fictícios; diga isso uma vez. Nunca invente números fora do que a ferramenta devolveu.",
  ].join("\n");
}
