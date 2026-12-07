import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeMatch,
  summary,
  type TableFilterField,
  type TableFilterMatch,
} from "../../src/components/table-filter-model.js";

function pendingField(selected: string[], match?: TableFilterMatch): TableFilterField {
  return {
    id: "pending",
    label: "Pendência",
    kind: "options",
    options: [
      { id: "class", label: "Sem turma" },
      { id: "contract", label: "Sem contrato" },
      { id: "documents", label: "Anexos" },
    ],
    selected,
    onChange: () => {},
    onClear: () => {},
    ...(match ? { match: { value: match, onChange: () => {} } } : {}),
  };
}

void describe("table filter match", () => {
  void it("applies the match mode only once two options are selected", () => {
    assert.equal(activeMatch(pendingField(["class"], "all")), null);
    assert.equal(activeMatch(pendingField(["class", "contract"], "all")), "all");
    assert.equal(activeMatch(pendingField(["class", "contract"], "any")), "any");
    assert.equal(activeMatch(pendingField(["class", "contract"])), null);
  });

  void it("names the all mode in the summary and leaves any unchanged", () => {
    assert.equal(summary(pendingField(["class", "contract"], "any")), "Sem turma, Sem contrato");
    assert.equal(
      summary(pendingField(["class", "contract"], "all")),
      "Ambas: Sem turma, Sem contrato",
    );
    assert.equal(
      summary(pendingField(["class", "contract", "documents"], "all")),
      "Todas: Sem turma, Sem contrato +1",
    );
    assert.equal(summary(pendingField(["class"], "all")), "Sem turma");
  });
});
