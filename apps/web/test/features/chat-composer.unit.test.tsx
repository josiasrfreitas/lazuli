import assert from "node:assert/strict";
import { after, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, type ReactElement } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot, hydrateRoot } = await import("react-dom/client");
const { PromptInput } = await import("../../src/features/chat-elements/prompt-input.js");
const { ModelSelect } = await import("../../src/features/chat-elements/model-select.js");

function mount(): { host: HTMLElement; show: (element: ReactElement) => void; close: () => void } {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return {
    host,
    show: (element) => act(() => root.render(element)),
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function field(host: HTMLElement): HTMLTextAreaElement {
  const element = host.querySelector("textarea");
  assert.ok(element);
  return element;
}

function type(element: HTMLTextAreaElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(
      element,
      value,
    );
    element.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

void it("keeps the focus and the typed question when the composer becomes a thin bar", () => {
  const { host, show, close } = mount();
  const composer = (compact: boolean): ReactElement => (
    <PromptInput busy={false} compact={compact} onAsk={() => {}} onStop={() => {}} />
  );
  show(composer(false));
  const before = field(host);
  act(() => before.focus());
  type(before, "E no semestre passado?");
  show(composer(true));
  assert.equal(field(host), before);
  assert.equal(document.activeElement, before);
  assert.equal(before.value, "E no semestre passado?");
  assert.ok(host.querySelector("[data-slot=input-group][data-inline]"));
  close();
});

void it("sends on Enter and breaks the line on Shift+Enter in the thin bar", () => {
  const { host, show, close } = mount();
  const asked: string[] = [];
  show(<PromptInput busy={false} compact onAsk={(text) => asked.push(text)} onStop={() => {}} />);
  const textarea = field(host);
  type(textarea, "Quantas turmas?");
  const press = (shiftKey: boolean): KeyboardEvent => {
    const event = new window.KeyboardEvent("keydown", {
      key: "Enter",
      shiftKey,
      bubbles: true,
      cancelable: true,
    });
    act(() => void textarea.dispatchEvent(event));
    return event;
  };
  assert.equal(press(true).defaultPrevented, false);
  assert.deepEqual(asked, []);
  assert.equal(press(false).defaultPrevented, true);
  assert.deepEqual(asked, ["Quantas turmas?"]);
  assert.equal(textarea.value, "");
  close();
});

void it("clears what was sent and keeps only what was explicitly refused", () => {
  const { host, show, close } = mount();
  const send = (): void =>
    act(() => {
      host
        .querySelector("form")
        ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
  const answers = [false, true, undefined] as const;
  for (const taken of answers) {
    show(<PromptInput busy={false} onAsk={() => taken} onStop={() => {}} />);
    type(field(host), "Quantas turmas?");
    send();
    assert.equal(field(host).value, taken === false ? "Quantas turmas?" : "");
  }
  close();
});

void it("keeps the model's price in the tooltip of the thin bar, not in its text", () => {
  const { host, show, close } = mount();
  show(
    <ModelSelect
      compact
      models={[{ id: "gpt-6-luna", inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5 }]}
      onChange={() => {}}
      value="gpt-6-luna"
    />,
  );
  const trigger = host.querySelector("[data-slot=select-trigger]");
  assert.equal(trigger?.getAttribute("aria-label"), "Modelo");
  assert.match(trigger?.getAttribute("title") ?? "", /GPT 6\.2 Luna · entrada/u);
  assert.equal(trigger?.textContent, "GPT 6.2 Luna");
  close();
});

void it("keeps what was typed before the page came alive", () => {
  const composer = (blocked: boolean): ReactElement => (
    <PromptInput blocked={blocked} busy={false} onAsk={() => {}} onStop={() => {}} />
  );
  const host = document.createElement("div");
  document.body.append(host);
  host.innerHTML = renderToString(composer(true));
  field(host).value = "Quantas turmas?";
  const roots: Root[] = [];
  act(() => {
    roots.push(hydrateRoot(host, composer(true)));
  });
  act(() => roots[0]?.render(composer(false)));
  assert.equal(field(host).value, "Quantas turmas?");
  act(() => roots[0]?.unmount());
  host.remove();
});
