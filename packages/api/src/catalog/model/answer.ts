import type { CatalogClient } from "../client.js";
import type { JsonValue } from "../definition.js";
import { parseAnswer, type Spec, type VisibleResult, type KnownResult } from "./blocks.js";
import { runQueryTool, type QueryOutputs } from "./query.js";

/** One per answer. Only calls executed by the bound request client can populate this map. */
class Answer {
  readonly #client: CatalogClient;
  readonly #results = new Map<string, KnownResult>();
  readonly #visible = new Map<string, VisibleResult>();
  readonly #ids = new Set<string>();

  constructor(client: CatalogClient) {
    this.#client = client;
  }

  async run(id: string, input: JsonValue): Promise<QueryOutputs> {
    if (id.length === 0 || this.#ids.has(id)) throw new Error("Identificador de chamada inválido.");
    this.#ids.add(id);
    const output = await runQueryTool(this.#client, input);
    const result = output.forInterface;
    if (result.status === "ok") {
      this.#results.set(id, result);
      this.#visible.set(id, { columns: result.columns, rows: result.model.rows });
    }
    return output;
  }

  /** Only this check can trigger a provider retry. */
  validateForModel(raw: JsonValue): ReturnType<typeof parseAnswer> {
    return parseAnswer(raw, this.#visible);
  }

  static validate(
    this: void,
    raw: JsonValue | Spec,
    answer: Answer,
  ): ReturnType<typeof parseAnswer> {
    return parseAnswer(raw, answer.#results);
  }
}

export function createAnswer(client: CatalogClient): Answer {
  return new Answer(client);
}

export const validateAnswer = Answer.validate;
