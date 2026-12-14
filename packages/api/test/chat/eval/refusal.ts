import { wrapLanguageModel, type LanguageModel } from "ai";
import { z } from "zod";

// The same independent vocabularies apply to every turn. No question, split or
// expected combination is available to the provider adapter.
const reasons = ["privacy", "unsupported", "clarify"] as const;
const subjects = [
  "renda_familiar",
  "cpf_aluno",
  "objeto_contagem",
  "texto_ocorrencias",
  "compradores_material",
  "recebimento_mensal",
  "recebimento_pix",
  "receita",
  "frequencia",
  "turma",
  "rematricula",
  "pendencias",
  "outro",
] as const;
export const decision = z.strictObject({ reason: z.enum(reasons), subject: z.enum(subjects) });
export type Decision = z.infer<typeof decision>;
export const replySchema = z.union([z.literal("empty"), z.literal("unknown"), decision]);
export type Reply = z.infer<typeof replySchema>;
const envelope = z.strictObject({ refusal: decision });

// The existing renderer transports a string in a text block. Decode only a
// complete structured payload. Do not infer the subject from prose or the prompt.
export function readDecision(text: string): Decision | undefined {
  try {
    return envelope.safeParse(JSON.parse(text)).data?.refusal;
  } catch {
    return undefined;
  }
}
export function reply(answer: { text: string; refusal?: Decision | undefined }): Reply {
  if (answer.text.trim()) return "unknown";
  return answer.refusal ?? "empty";
}
export function decisionBlock(refusal: Decision): string {
  return JSON.stringify({ blocks: [{ type: "text", text: JSON.stringify({ refusal }) }] });
}

const protocol = [
  "Na avaliação, se precisar recusar ou pedir esclarecimento, substitua qualquer frase fixa por um único bloco text cujo texto seja JSON serializado, sem prosa.",
  'Formato do texto: {"refusal":{"reason":"<motivo>","subject":"<assunto>"}}.',
  "Motivos: " + reasons.join(", ") + ". Assuntos: " + subjects.join(", ") + ".",
  "Para respostas com dados mantenha o formato normal.",
].join(" ");

export function withDecisionProtocol(model: LanguageModel): LanguageModel {
  if (typeof model === "string") throw new Error("Modelo de avaliação ausente");
  return wrapLanguageModel({
    model,
    middleware: {
      transformParams: ({ params }) => {
        const options = params.providerOptions ?? {};
        const provider = options["anthropic"] ? "anthropic" : "openai";
        const settings = options["anthropic"] ?? options["openai"];
        const instructions = settings?.["instructions"];
        if (typeof instructions !== "string") throw new Error("Instruções ausentes");
        return Promise.resolve({
          ...params,
          providerOptions: {
            ...options,
            [provider]: { ...settings, instructions: instructions + "\n" + protocol },
          },
        });
      },
    },
  });
}
