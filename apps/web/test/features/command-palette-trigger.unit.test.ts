import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaletteTrigger } from "../../src/features/command-palette/command-palette.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

void it("passes the dialog trigger props through to the search button", () => {
  const markup = renderToStaticMarkup(
    createElement(PaletteTrigger, { "aria-haspopup": "dialog", "aria-expanded": false }),
  );
  assert.match(markup, /aria-label="Buscar no sistema"/u);
  assert.match(markup, /aria-haspopup="dialog"/u);
  assert.match(markup, /aria-expanded="false"/u);
});
