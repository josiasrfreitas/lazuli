import assert from "node:assert/strict";
import { it } from "node:test";

import { fromDocument, fromWhatsApp, plainText, toDocument } from "../../src/components/notes/text";

/** Whatever was typed has to survive opening and saving, character by character. */
const TRICKY: readonly string[] = [
  "# Ligar",
  "---",
  "nota <3",
  "<b>oi</b> <script>alert(1)</script> &amp;",
  "https://exemplo.com.br/a_b_c e [link](http://x.y)",
  "```js\ncodigo\n```",
  "> citado\n| a | b |",
  "**negrito** e *itálico* e ***os dois***",
  "**a *b* c** d",
  "2 * 3 * 4 = 24, **aberto, * só, ****",
  "_sublinha_ e __dupla__",
  "- um\n- dois\n  - dentro\n  - outro\n- três",
  "1. um\n2. dois\n\n5. cinco\n7. sete",
  "* asterisco\n-sem espaço\n - um espaço\n      - fundo demais",
  "linha\n\n\n  três quebras e espaços  no  fim   ",
  "\n\ncomeça em branco\n",
  "- \n-\n- fim",
  "1) parêntese\n0. zero\n01. com zero",
  "** espaço ** e * espaço *",
  "a**b**c*d*e",
  String.raw`\*escapado\* \# barra`,
  "- **item** com *marca*\ntexto logo depois",
];

for (const [index, body] of TRICKY.entries())
  void it(`keeps the text as it was typed, case ${index + 1}`, () => {
    assert.equal(fromDocument(toDocument(body)), body);
  });

void it("turns the marks of a pasted WhatsApp message into ours", () => {
  assert.equal(fromWhatsApp("*oi* e _tchau_\r\n• um"), "**oi** e *tchau*\n- um");
});

void it("gives the words without the marks for a glimpse", () => {
  assert.equal(plainText("**Ligou** hoje:\n\n- pode às *terças*"), "Ligou hoje: pode às terças");
});
