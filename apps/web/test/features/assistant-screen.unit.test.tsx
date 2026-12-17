import assert from "node:assert/strict";
import { after, it } from "node:test";
import type { AnswerEvent, ResultRequest } from "@lazuli/api";
import { JSDOM } from "jsdom";
import { act } from "react";

import type { AssistantEngine } from "../../src/features/assistant/engine.js";

// Install the document before Base UI and React DOM choose their browser effects.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { window } = dom;
class Observer {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(window, {
  matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
});
window.HTMLElement.prototype.scrollTo = () => {};
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  ResizeObserver: Observer,
  IntersectionObserver: Observer,
  matchMedia: window.matchMedia,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { AssistantHome } = await import("../../src/features/assistant/assistant-home.js");
const { recordedEngine } = await import("../../src/features/assistant/recorded/engine.js");

type Screen = { host: HTMLElement; close: () => void };

function open(engine: AssistantEngine): Screen {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <AssistantHome
        engine={engine}
        frame={({ newConversation, body }) => (
          <>
            {newConversation}
            {body}
          </>
        )}
        name="Pessoa Exemplo"
      />,
    ),
  );
  return {
    host,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button({ host }: Screen, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === name || one.textContent.trim() === name,
  );
  assert.ok(found, `button "${name}"`);
  return found;
}

async function press(screen: Screen, name: string): Promise<void> {
  await act(async () => {
    button(screen, name).click();
    await Promise.resolve();
  });
}

async function until(holds: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !holds(); turn += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  assert.ok(holds(), "the screen never reached the expected state");
}

const OVERDUE = "Quem está com mensalidade atrasada?";

/** The recorded engine at full speed, keeping what the screen asked for. */
function spied(answer?: AssistantEngine["answer"]): {
  engine: AssistantEngine;
  reads: ResultRequest[];
} {
  const recorded = recordedEngine(0);
  const reads: ResultRequest[] = [];
  return {
    reads,
    engine: {
      answer: answer ?? recorded.answer,
      read: (request, signal) => {
        reads.push(request);
        return recorded.read(request, signal);
      },
    },
  };
}

void it("opens with four questions and the promise to change nothing", () => {
  const screen = open(spied().engine);
  assert.match(screen.host.textContent, /Lápis/u);
  assert.match(screen.host.textContent, /não altero nada/u);
  assert.equal(
    [...screen.host.querySelectorAll("button")].filter((one) => one.textContent.endsWith("?"))
      .length,
    4,
  );
  screen.close();
});

void it("asks the server for each page and for the order, and never sorts the page it has", async () => {
  const { engine, reads } = spied();
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll("tbody tr").length === 25);
  assert.match(screen.host.textContent, /63 registros/u);
  assert.match(screen.host.querySelector("tfoot")?.textContent ?? "", /Total/u);
  await press(screen, "Próxima página");
  await until(() => reads.at(-1)?.offset === 25);
  const header = [...screen.host.querySelectorAll("th button")].find((one) =>
    one.textContent.includes("Falta pagar"),
  );
  assert.ok(header instanceof window.HTMLButtonElement);
  await act(async () => {
    header.click();
    await Promise.resolve();
  });
  await until(() => reads.at(-1)?.sort?.column === "saldo_reais");
  assert.equal(reads.at(-1)?.offset, 0);
  assert.ok(reads.every((read) => read.limit === 25));
  screen.close();
});

void it("shows the rest of the answer when one part fails", async () => {
  const broken: AnswerEvent[] = [
    { type: "text", position: 0, delta: "São quatro turmas." },
    {
      type: "part",
      position: 1,
      part: { type: "table", result: "missing", columns: ["turma"], title: "Some" },
    },
    {
      type: "part",
      position: 2,
      part: { type: "table", result: "seats", columns: ["inexistente"], title: "Outra" },
    },
    {
      type: "part",
      position: 3,
      part: { type: "table", result: "seats", columns: ["turma"], title: "Turmas" },
    },
    { type: "done" },
  ];
  const { engine } = spied(async function* () {
    yield* broken;
    await Promise.resolve();
  });
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.querySelectorAll("tbody tr").length === 4);
  await until(() => screen.host.querySelectorAll("[role=note]").length === 2);
  assert.match(screen.host.textContent, /São quatro turmas\./u);
  screen.close();
});

void it("stops the engine, keeps what arrived and answers again on request", async () => {
  const signals: AbortSignal[] = [];
  const { engine } = spied(async function* (_input, signal) {
    signals.push(signal);
    yield { type: "text", position: 0, delta: signals.length === 1 ? "Pela metade" : "Inteira" };
    if (signals.length === 1)
      await new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("stopped"))),
      );
    yield { type: "done" };
  });
  const screen = open(engine);
  await press(screen, OVERDUE);
  await until(() => screen.host.textContent.includes("Pela metade"));
  await press(screen, "Parar resposta");
  assert.equal(signals[0]?.aborted, true);
  assert.match(screen.host.textContent, /Pela metade/u);
  await press(screen, "Tentar de novo");
  await until(() => screen.host.textContent.includes("Inteira"));
  assert.doesNotMatch(screen.host.textContent, /Pela metade/u);
  screen.close();
});
