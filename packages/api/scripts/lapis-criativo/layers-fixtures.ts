import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { sourceLabels } from "../../src/assistant/presentation.js";
import { sources } from "../../src/assistant/sources/index.js";
import { examples } from "./layers-examples.js";
import { resultsFor } from "./layers-results.js";
import { resolveLayers } from "./layers.js";

/*
 * Writes what the server would send for each example, for the Storybook story to draw:
 * `pnpm --filter @lazuli/api exec tsx scripts/lapis-criativo/layers-fixtures.ts`. No model, no
 * database.
 */
const NAMES: ReadonlyMap<string, string> = new Map([
  ["TURMA_001", "T-2041"],
  // The app reads these names from its own table of payment methods.
  ["PIX", "Pix"],
  ["CREDIT", "Crédito"],
  ["BOLETO", "Boleto"],
]);
const labels = sourceLabels(
  sources.map((source) => ({
    ...source,
    columns: Object.entries(source.columns).map(([name, column]) => ({ ...column, name })),
  })),
);
const target = fileURLToPath(
  new URL("../../../../apps/storybook/src/patterns/lapis-layers.fixtures.json", import.meta.url),
);

const drawn = [];
for (const { id, question, chart } of examples) {
  const { results, proof } = await resultsFor(id);
  const { chart: ready, problems } = await resolveLayers(chart, {
    load: async (name) => {
      const result = results.get(name);
      if (!result) throw new Error("No result " + name);
      return result;
    },
    messages: [question],
    proof,
    labels,
    reveal: (text) =>
      NAMES.get(text) ?? text.replaceAll(/[A-Z]+_\d+/gu, (alias) => NAMES.get(alias) ?? alias),
    today: "2026-12-17",
  });
  if (!ready || problems.length > 0) throw new Error(`${id}: ${problems.join(" ")}`);
  drawn.push({ id, question, chart: ready });
}
await writeFile(target, JSON.stringify(drawn, null, 2) + "\n");
