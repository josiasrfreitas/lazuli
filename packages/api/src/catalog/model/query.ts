import { z } from "@lazuli/validators";

import type { CatalogClient } from "../client.js";
import type { JsonValue } from "../definition.js";
import type { CatalogEntry } from "../listing.js";
import type { CatalogResult } from "../run.js";

const periods = { months: "{from,to} AAAA-MM", semester: "{semester}", none: "—" };

function line(item: CatalogEntry): string {
  const filters = item.filters.map(({ name, values }) =>
    values ? `${name}(${values.join("|")})` : name,
  );
  const dimensions = item.dimensions.map(({ name }) => name);
  const columns = item.columns.map(({ name, type }) => `${name}:${type}`);
  const { min, max, default: defaults } = item.groupBy;
  return [
    `- ${item.key}: ${item.description}`,
    `period: ${periods[item.period]}`,
    `groupBy[${min}..${max}]: ${dimensions.join(",")} (padrão [${defaults.join(",")}])`,
    `filters: ${filters.join(",") || "—"}`,
    `colunas: ${columns.join(",")}`,
  ].join(" | ");
}

/** Cacheable prefix in registry order, with no clock, request or person identifiers. */
export function listingForModel(client: CatalogClient): string {
  const entries = client.list("model").items;
  if (entries.length === 0) return "";
  return [
    "input opcional por campo: period, groupBy (lista), filters (objeto de textos), sort {column,direction:asc|desc}, limit (1..5000). — indica campo indisponível.",
    ...entries.map((item) => line(item)),
  ].join("\n");
}

type QueryTool = {
  name: "consultar";
  description: string;
  inputSchema: {
    type: "object";
    properties: { key: { type: "string"; enum: string[] }; input: { type: "object" } };
    required: string[];
    additionalProperties: false;
  };
};
export function queryTool(client: CatalogClient): QueryTool | undefined {
  const keys = client.list("model").items.map(({ key }) => key);
  if (keys.length === 0) return undefined;
  return {
    name: "consultar",
    description:
      "Consulte um item do catálogo pela chave key e pelos parâmetros em input ({} para os padrões).",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", enum: keys },
        input: { type: "object" },
      },
      required: ["key", "input"],
      additionalProperties: false,
    },
  };
}

const envelope = z
  .object({
    key: z.string().min(1),
    // The item's strict schema validates the contents in run.
    input: z.record(z.custom<JsonValue>()),
  })
  .strict();

const messages = {
  invalid: "Consulta inválida. Confira a chave e os parâmetros.",
  denied: "Consulta não autorizada.",
  error: "Não foi possível concluir a consulta.",
};

export type QueryOutputs = {
  forInterface: CatalogResult;
  forModel:
    | Extract<CatalogResult, { status: "ok" }>["model"]
    | {
        code:
          | keyof typeof messages
          | NonNullable<Extract<CatalogResult, { status: "invalid" }>["code"]>;
        message: string;
      };
};
function outputs(forInterface: CatalogResult): QueryOutputs {
  const forModel =
    forInterface.status === "ok"
      ? forInterface.model
      : { code: forInterface.status, message: messages[forInterface.status] };
  return { forInterface, forModel };
}

/** The chat associates both outputs with the provider's call id. Send only forModel back. */
export async function runQueryTool(
  client: CatalogClient,
  rawInput: JsonValue,
): Promise<QueryOutputs> {
  const parsed = envelope.safeParse(rawInput);
  if (!parsed.success || !client.list("model").items.some(({ key }) => key === parsed.data.key))
    return outputs({ status: "invalid", message: messages.invalid });
  return outputs(await client.run(parsed.data.key, parsed.data.input));
}
