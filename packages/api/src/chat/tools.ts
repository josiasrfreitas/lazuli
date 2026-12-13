import { z } from "@lazuli/validators";
import { tool, type InferUITools, type Tool, type UIDataTypes, type UIMessage } from "ai";

import {
  enrollmentAggregate,
  fictitiousEnrollments,
  type FictitiousEnrollments,
} from "./fictitious-enrollments.js";

const monthSchema = z
  .string()
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u)
  .describe("Calendar month as YYYY-MM");

const MONTH_KEY_LENGTH = 7;

export type ChatTools = {
  enrollmentsByMonth: Tool<{ startMonth: string; endMonth: string }, FictitiousEnrollments>;
};

export type ChatToolOptions = {
  /** Today in `America/Sao_Paulo`, as `YYYY-MM-DD`. */
  today: string;
  /** Lab switch: makes the tool throw so the interface's error state can be exercised. */
  simulateToolFailure?: boolean;
};

/**
 * The chat's tools. Each tool returns the full result to the interface and declares, in
 * `toModelOutput`, the reduced aggregate that is the only thing sent back to the model. The same
 * set must be given to `convertToModelMessages` and to `streamText`: the first applies
 * `toModelOutput` to results the client sends back in the history of later turns.
 */
export function createChatTools(options: ChatToolOptions): ChatTools {
  return {
    enrollmentsByMonth: tool({
      description:
        "New enrollments per month for an inclusive period (fictitious demonstration data). " +
        "The interface renders the chart and the list of enrollments from this call.",
      inputSchema: z.object({ startMonth: monthSchema, endMonth: monthSchema }),
      execute: ({ startMonth, endMonth }): FictitiousEnrollments => {
        if (options.simulateToolFailure === true)
          throw new Error("Falha simulada pelo laboratório.");
        return fictitiousEnrollments({
          startMonth,
          endMonth,
          currentMonth: options.today.slice(0, MONTH_KEY_LENGTH),
        });
      },
      toModelOutput: ({ output }) => ({ type: "json", value: enrollmentAggregate(output) }),
    }),
  };
}

/** Message shape shared by the route and the interface; tool parts are `tool-<toolName>`. */
export type ChatUIMessage = UIMessage<never, UIDataTypes, InferUITools<ChatTools>>;

export function chatInstructions(today: string): string {
  return [
    "Você é o assistente do Lazuli, o sistema de gestão de uma escola de inglês no Brasil.",
    `Hoje é ${today} (fuso de São Paulo).`,
    "Responda em português do Brasil, em no máximo três frases.",
    "Para qualquer pergunta sobre matrículas, chame a ferramenta enrollmentsByMonth com o período " +
      "pedido; um semestre são seis meses e o período termina no mês atual quando não for dito.",
    "A interface já mostra o gráfico e a lista: comente o total e o destaque, sem repetir a tabela.",
    "Os dados são fictícios; diga isso uma vez. Nunca invente números fora do que a ferramenta devolveu.",
  ].join("\n");
}
