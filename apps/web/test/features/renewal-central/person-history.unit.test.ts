import assert from "node:assert/strict";
import { it } from "node:test";

import { historyLines } from "../../../src/features/renewal-central/person-history";

type Act = Parameters<typeof historyLines>[0][number];
const act = (kind: string, second: number): Act =>
  ({
    id: kind + second,
    kind,
    createdAt: new Date(second * 1000),
    recordedBy: { name: "Ana" },
  }) as Act;
const lines = (...acts: Act[]): [string, boolean][] =>
  historyLines(acts).map((line) => [line.act.kind, line.undone]);

void it("puts a decision and its immediate undo in one line", () => {
  assert.deepEqual(
    lines(
      act("CENTRAL_undo", 12),
      act("CENTRAL_move", 10),
      act("CENTRAL_unconfirm", 8),
      act("CENTRAL_confirm", 6),
      act("PUBLISHED", 1),
    ),
    [
      ["CENTRAL_move", true],
      ["CENTRAL_confirm", true],
      ["PUBLISHED", false],
    ],
  );
});

void it("keeps both lines when someone else, or much later, undid it, or it is another decision", () => {
  assert.equal(
    lines({ ...act("CENTRAL_undo", 12), recordedBy: { name: "Bia" } }, act("CENTRAL_move", 10))
      .length,
    2,
  );
  assert.equal(lines(act("CENTRAL_undo", 600), act("CENTRAL_move", 10)).length, 2);
  assert.equal(lines(act("CENTRAL_unconfirm", 12), act("CENTRAL_move", 10)).length, 2);
  assert.equal(lines(act("CENTRAL_undo", 12), act("PUBLISHED", 10)).length, 2);
});
