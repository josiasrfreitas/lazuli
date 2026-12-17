import { it } from "node:test";
import assert from "node:assert/strict";
import { sourceLabels } from "../../src/assistant/presentation.js";
import { sources } from "../../src/assistant/sources/index.js";

void it("describes every closed category and only the columns the viewer can read", () => {
  const metadata = sourceLabels(
    sources.map((source) => ({
      ...source,
      columns: Object.entries(source.columns)
        .filter(([key]) => key !== "professor")
        .map(([name, column]) => ({ name, ...column })),
    })),
  );
  for (const source of sources) {
    const shown = metadata[source.key];
    assert.ok(shown?.subject);
    assert.equal(shown.columns.professor, undefined);
    for (const [name, column] of Object.entries(source.columns)) {
      if (name === "professor") continue;
      const display = shown.columns[name];
      assert.ok(display?.label);
      for (const code of column.acceptedValues ?? []) assert.ok(display.values?.[code]);
    }
  }
  assert.equal(metadata.lista_parcelas?.columns.situacao?.values?.WAIVED, "Dispensada");
});
