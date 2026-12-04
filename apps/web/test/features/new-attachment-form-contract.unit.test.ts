import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NewAttachment } from "../../src/features/students/profile/new-attachment.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

void it("offers a named attachment with an optional description before selecting a file", () => {
  const markup = renderToStaticMarkup(
    React.createElement(NewAttachment, { onCancel() {}, onContinue() {} }),
  );
  const inputs = markup.match(/<input\b[^>]*>/g) ?? [];
  assert.equal(inputs.length, 2);
  assert.match(inputs[0] ?? "", /name="title"/);
  assert.match(inputs[0] ?? "", /required/);
  assert.match(inputs[1] ?? "", /name="description"/);
  for (const input of inputs) {
    assert.match(input, /placeholder="[^"]+"/);
    assert.match(input, /autocomplete="off"/i);
  }
  assert.match(markup, /type="submit"/);
});
