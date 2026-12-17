import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { classDirectory } from "../../src/assistant/class-names.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import { view } from "../../src/assistant/prompt.js";
import { page, grants } from "../../src/assistant/window.js";
import type { Result } from "../../src/assistant/result.js";
import { generateClassInternalCode } from "../../src/classes/internal-code.js";

type ClassRow = Parameters<typeof classDirectory>[0][number];
function group(id: string): ClassRow {
  return {
    id,
    internalCode: generateClassInternalCode(2026),
    portalClassName: "PGM-SEG/QUA-14:00",
    scheduleType: "REGULAR",
    format: "IN_PERSON",
    semester: {
      name: "2026.2",
      startDate: new Date("2026-07-01"),
      endDate: new Date("2026-12-31"),
    },
    sharedStage: { internalCode: "PGM", track: { name: "Regular" } },
    scheduleSlots: (["WEDNESDAY", "MONDAY"] as const).map((weekday) => ({
      weekday,
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T15:00Z"),
    })),
  };
}
void it("recognizes a generated code and the displayed name but reveals only the name", () => {
  const row = group("a");
  const aliases = new Aliases(createAliasBook(), classDirectory([row]));
  const token = aliases.mask(row.internalCode);
  assert.match(token, /^TURMA_\d+$/u);
  assert.equal(aliases.mask(row.portalClassName), token);
  assert.equal(aliases.deliver("Turma " + token).text, "Turma PGM-SEG/QUA-14:00");
});
void it("keeps handwritten codes and never takes a person's name from a personalized portal label", () => {
  const manual = { ...group("a"), internalCode: "Grupo Azul" };
  const ppt: ClassRow = {
    ...group("b"),
    sharedStage: null,
    scheduleType: "PERSONALIZED",
    portalClassName: "PPT/EXEMPLO-SEG/QUA-14:00",
  };
  const aliases = new Aliases(createAliasBook(), classDirectory([manual, ppt]));
  assert.equal(aliases.deliver(aliases.mask(manual.internalCode)).text, manual.internalCode);
  const token = aliases.mask(ppt.internalCode);
  assert.equal(aliases.mask(ppt.portalClassName), token);
  assert.equal(aliases.mask("PPT-SEG/QUA-14:00"), token);
  assert.equal(aliases.deliver(token).text, "PPT-SEG/QUA-14:00");
});
void it("keeps equal schedules distinct in grouping and in the table and chart window", async () => {
  const first = group("a");
  const second = group("b");
  const book = createAliasBook();
  const aliases = new Aliases(book, classDirectory([second, first]));
  const ambiguous = aliases.mask(first.portalClassName);
  assert.match(ambiguous, /PESSOA_AMBIGUA_/u);
  assert.equal(ambiguous.match(/TURMA_\d+/gu)?.length, 2);
  const rows = [first, second, first].map((row) => ({ turma: aliases.token(row.id) }));
  const result: Result = {
    name: "lista_turmas",
    columns: [{ name: "turma", type: "text" }],
    rows,
    total: 3,
    filters: {},
    cut: false,
  };
  book.reads.set("r1", grants(result));
  const grouped = await calculate(
    { ids: ["r1"], steps: [{ op: "group", by: ["turma"], metrics: { total: "count" } }] },
    { results: new Map([["r1", result]]), engine: "steps" },
  );
  assert.equal(grouped.total, 2);
  assert.doesNotMatch(JSON.stringify(view("r2", grouped)), /PGM|TUR-2026/u);
  const restored = new Aliases(book, classDirectory([first, second]));
  const shown = page(
    { conversation: "c", result: "r2", columns: ["turma", "total"], offset: 0, limit: 10 },
    { result: grouped, aliases: restored },
  );
  assert.deepEqual(shown.rows, [
    { turma: "PGM-SEG/QUA-14:00 · 2026.2", total: 2 },
    { turma: "PGM-SEG/QUA-14:00 · 2026.2 · 2", total: 1 },
  ]);
  for (const [index, row] of shown.rows.entries())
    assert.equal(restored.mask(String(row.turma)), grouped.rows[index]?.turma);
});
