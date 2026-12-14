import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Hint, markHintSeen } from "../../src/components/hint.js";

function withStorage(initial: string | null, run: (stored: () => string | null) => void): void {
  let value = initial;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: () => value,
        setItem: (_key: string, next: string) => {
          value = next;
        },
      },
    },
  });
  try {
    run(() => value);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

void it("remembers each read hint once, next to the ones already read", () => {
  withStorage('["leads.english-experience"]', (stored) => {
    markHintSeen("leads.pending-allocation");
    markHintSeen("leads.pending-allocation");
    assert.deepEqual(JSON.parse(stored() ?? "[]"), [
      "leads.english-experience",
      "leads.pending-allocation",
    ]);
  });
});

void it("recovers from an unreadable record instead of breaking the page", () => {
  withStorage("not json", (stored) => {
    markHintSeen("leads.pending-allocation");
    assert.deepEqual(JSON.parse(stored() ?? "[]"), ["leads.pending-allocation"]);
  });
});

void it("renders quiet on the server, so nothing pulses before the browser knows what was read", () => {
  const markup = renderToStaticMarkup(
    createElement(Hint, {
      id: "leads.pending-allocation",
      title: "Deixar alocação pendente",
      children: "x",
    }),
  );
  assert.match(markup, /data-state="seen"/u);
  assert.match(markup, /aria-label="Dica sobre Deixar alocação pendente"/u);
});
