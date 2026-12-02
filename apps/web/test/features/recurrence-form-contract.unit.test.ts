import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement, createRef } from "react";
import { renderWithQueries } from "../support/query-render.js";
import { RecurrenceForm } from "../../src/features/expenses/change-recurrence-dialog.js";

const render = (action: "adjust" | "end"): string =>
  renderWithQueries(
    createElement(RecurrenceForm, {
      action,
      expenseId: "expense",
      first: createRef<HTMLInputElement>(),
      pending: false,
      failure: undefined,
      submit: () => {},
      close: () => {},
    }),
  );

void it("asks for a competence in both confirmations and an amount and scope only for adjustments", () => {
  const adjust = render("adjust");
  assert.match(adjust, /Só neste mês/);
  assert.match(adjust, /Deste mês em diante/);
  const end = render("end");
  assert.match(end, /Último mês devido/);
  assert.doesNotMatch(end, /name="amount"/);
  assertForm(adjust, ["competence", "amount"]);
  assertForm(end, ["competence"]);
});

function assertForm(html: string, fields: string[]): void {
  assert.equal(html.match(/<form\b/g)?.length, 1);
  assert.match(html, /type="submit"/);
  assert.match(html, /placeholder="MM\/AAAA"/);
  const controls = html.match(/<input\b[^>]*>/g) ?? [];
  assert.deepEqual(
    controls.map((tag) => /name="([^"]+)"/.exec(tag)?.[1]),
    fields,
  );
  assert.ok(
    controls.every((tag) => /placeholder="[^"]+"/.test(tag) && /autoComplete="off"/i.test(tag)),
  );
}
