import { Output } from "ai";
import { z } from "zod/v4";

import { output as currentOutput } from "../../src/assistant/parts.js";
import { part } from "../../src/assistant/part-schema.js";
import { examples } from "./layers-examples.js";
import { layeredChart, layersGuide } from "./layers-schema.js";

/*
 * N0 is the Lápis of today. N1 adds the chart of layers with the least that explains it; N2 adds
 * when to reach for it and three short examples. Model, data, tools and questions stay the same.
 */
export const levels = ["N0", "N1", "N2"] as const;
export type Level = (typeof levels)[number];

const layered = Output.object({
  schema: z.strictObject({ parts: z.array(z.union([part, layeredChart])) }),
});
const SHOWN = ["media-e-melhor-mes", "semestres", "paineis"];
const shown = examples
  .filter(({ id }) => SHOWN.includes(id))
  .map(({ question, chart }) => `“${question}” → ${JSON.stringify(chart)}`)
  .join("\n");
const composing = `Use layers quando a pergunta junta medidas, períodos, uma referência ou um destaque; para uma medida só, chart basta. Escolha pelo que a pessoa quer ver: nível em barras, trajetória em linha, normal ou combinado em rule, variação em band. Duas ou três camadas bastam. Se pedirem algo mais revelador, mude o recorte, não a decoração: mostre o que o quadro anterior escondia (concentração, quem foge do padrão, mudança de ritmo), com até 3 cálculos novos, e diga em uma frase o que aparece.
Exemplos:
${shown}`;

export function outputOf(level: Level): typeof currentOutput {
  // Both are envelopes of parts; the loop reads the text itself.
  return level === "N0" ? currentOutput : (layered as unknown as typeof currentOutput);
}
export function guideOf(level: Level): string {
  if (level === "N0") return "";
  return "\n" + (level === "N1" ? layersGuide : layersGuide + "\n" + composing);
}
